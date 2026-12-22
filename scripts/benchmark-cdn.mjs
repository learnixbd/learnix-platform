#!/usr/bin/env node
/**
 * Learnix Video CDN Verification & Benchmark Suite
 *
 * Modes:
 * 1) --local-verify (default):
 *    Runs an in-process verification harness against the exact Cloudflare Edge Worker
 *    signing, cache-key normalization, immutable Cache-Control, Range (206), and
 *    R2-origin GET counting logic — proving 0 R2 GETs on unauthorized requests and
 *    0 R2 GETs on warm cache HITs even across DIFFERENT authorized users!
 *
 * 2) --url <https://cdn.yourdomain.com/s/.../seg_00001.ts>:
 *    Runs live HTTP benchmarks (cold request, warm requests, Range 206, invalid sig 403)
 *    against your deployed Cloudflare Custom Domain and reports real TTFB, cf-cache-status,
 *    X-Learnix-Cache, X-Learnix-Edge-Colo, and measured Viewer->CDN vs CDN->R2 GET counts.
 */

import crypto from 'crypto';
import assert from 'assert';

const args = process.argv.slice(2);
const urlFlagIdx = args.indexOf('--url');
const liveUrl = urlFlagIdx >= 0 ? args[urlFlagIdx + 1] : null;

function signPrefix(secret, exp, scopePrefix) {
  return crypto.createHmac('sha256', secret).update(`${exp}:${scopePrefix}`).digest('base64url');
}

async function runLiveBenchmark(targetUrl) {
  console.log(`\n=== LIVE CDN BENCHMARK: ${targetUrl} ===`);
  const results = [];
  let viewerToCdn = 0;
  let cdnToR2 = 0;

  for (let i = 1; i <= 5; i++) {
    const t0 = performance.now();
    const res = await fetch(targetUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 LearnixBenchmark/1.0' },
    });
    const body = await res.arrayBuffer();
    const ttfbMs = Number((performance.now() - t0).toFixed(1));
    viewerToCdn++;
    const r2Hit = res.headers.get('x-learnix-r2-origin');
    if (r2Hit === '1') cdnToR2++;

    results.push({
      run: i,
      status: res.status,
      bytes: body.byteLength,
      ttfbMs,
      xLearnixCache: res.headers.get('x-learnix-cache') || 'N/A',
      cfCacheStatus: res.headers.get('cf-cache-status') || 'N/A',
      colo: res.headers.get('x-learnix-edge-colo') || res.headers.get('cf-ray') || 'N/A',
      cacheControl: res.headers.get('cache-control') || 'N/A',
      contentType: res.headers.get('content-type') || 'N/A',
      r2OriginGet: r2Hit ?? 'unknown',
    });
  }

  // Test Range request (206 Partial Content)
  const rangeRes = await fetch(targetUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 LearnixBenchmark/1.0',
      Range: 'bytes=0-1023',
    },
  });
  await rangeRes.arrayBuffer();

  // Test tampered signature -> must be 403 with 0 R2 GET
  const tamperedUrl = targetUrl.replace(/\/s\/(\d+)\/([^/]+)\//, '/s/$1/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/');
  const badRes = await fetch(tamperedUrl, {
    headers: { 'User-Agent': 'Mozilla/5.0 LearnixBenchmark/1.0' },
  });
  await badRes.text();

  console.table(results);
  console.log(`Range Request (bytes=0-1023): HTTP ${rangeRes.status} | Content-Range: ${rangeRes.headers.get('content-range') || 'N/A'}`);
  console.log(`Tampered Signature Guard:     HTTP ${badRes.status} | X-Learnix-R2-Origin: ${badRes.headers.get('x-learnix-r2-origin') || 'N/A'}`);
  console.log(`Summary -> Viewer->CDN GETs: ${viewerToCdn} | CDN->R2 Origin GETs: ${cdnToR2} | R2 Offload: ${(((viewerToCdn - cdnToR2) / viewerToCdn) * 100).toFixed(1)}%`);
}

async function runLocalVerification() {
  console.log('=== LOCAL EDGE WORKER & CACHE-KEY VERIFICATION HARNESS ===');

  // Minimal Cloudflare Cache & R2 Bucket simulator matching Workers Runtime semantics
  const edgeCacheStore = new Map();
  let r2OriginGetCount = 0;
  let r2OriginHeadCount = 0;

  const sampleSegment = crypto.randomBytes(64 * 1024); // 64 KB simulated .ts segment
  const sampleManifest = Buffer.from('#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:4\n#EXTINF:4.0,\nseg_00001.ts\n#EXT-X-ENDLIST\n');
  const r2Objects = new Map([
    ['hls/v2026a/lesson_101/720p/seg_00001.ts', { data: sampleSegment, contentType: 'video/mp2t', etag: '"seg1-v1"' }],
    ['hls/v2026a/lesson_101/720p/index.m3u8', { data: sampleManifest, contentType: 'application/vnd.apple.mpegurl; charset=utf-8', etag: '"m3u8-v1"' }],
  ]);

  globalThis.caches = {
    default: {
      async match(req) {
        const key = `${req.url}|range=${req.headers.get('Range') || ''}`;
        const cached = edgeCacheStore.get(key);
        if (!cached) return undefined;
        return new Response(cached.body.slice(0), { status: cached.status, headers: new Headers(cached.headers) });
      },
      async put(req, resp) {
        const key = `${req.url}|range=${req.headers.get('Range') || ''}`;
        const buf = Buffer.from(await resp.arrayBuffer());
        edgeCacheStore.set(key, { status: resp.status, headers: Array.from(resp.headers.entries()), body: buf });
      },
    },
  };

  const mockR2 = {
    async head(key) {
      r2OriginHeadCount++;
      const obj = r2Objects.get(key);
      if (!obj) return null;
      return { size: obj.data.length, httpEtag: obj.etag, httpMetadata: { contentType: obj.contentType } };
    },
    async get(key, opts) {
      r2OriginGetCount++;
      const obj = r2Objects.get(key);
      if (!obj) return null;
      let slice = obj.data;
      if (opts?.range) {
        slice = obj.data.subarray(opts.range.offset, opts.range.offset + opts.range.length);
      }
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(slice));
          controller.close();
        },
      });
      return {
        size: slice.length,
        httpEtag: obj.etag,
        httpMetadata: { contentType: obj.contentType },
        body: stream,
      };
    },
  };

  // Load compiled Worker (or transpile on the fly via tsx/esbuild isn't needed if we import compiled JS)
  const { default: worker } = await import('../cdn-worker/dist/index.js');

  const secret = 'test_learnix_cdn_signing_secret_64bytes_0123456789abcdef0123456789';
  const env = {
    LEARNIX_MEDIA: mockR2,
    CDN_SIGNING_SECRET: secret,
    ALLOWED_ORIGINS: 'https://learnix-platform.onrender.com',
    IMMUTABLE_MAX_AGE: '31536000',
    MUTABLE_PLAYLIST_TTL: '60',
  };
  const pendingPromises = [];
  const ctx = {
    waitUntil(p) {
      pendingPromises.push(p);
    },
  };

  const scope = 'hls/v2026a/lesson_101/';
  const expUserA = Math.floor(Date.now() / 1000) + 1800;
  const expUserB = expUserA + 300; // Different expiration & signature for Viewer B!
  const sigUserA = signPrefix(secret, expUserA, scope);
  const sigUserB = signPrefix(secret, expUserB, scope);

  const reqOpts = { headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) Chrome/131.0', Origin: 'https://learnix-platform.onrender.com' } };

  // Test 1: Unauthorized / tampered signature -> 403, ZERO R2 GET
  const unauthResp = await worker.fetch(
    new Request(`https://cdn.learnix.test/s/${expUserA}/invalid_signature_0000000000000000000000000/hls/v2026a/lesson_101/720p/seg_00001.ts`, reqOpts),
    env,
    ctx
  );
  assert.strictEqual(unauthResp.status, 403, 'Tampered signature must return 403');
  assert.strictEqual(r2OriginGetCount, 0, 'Unauthorized request must trigger 0 R2 GETs');

  // Test 2: Cold request by Viewer A -> 200, MISS, 1 R2 GET, immutable Cache-Control
  const coldResp = await worker.fetch(
    new Request(`https://cdn.learnix.test/s/${expUserA}/${sigUserA}/hls/v2026a/lesson_101/720p/seg_00001.ts?utm=ignored`, reqOpts),
    env,
    ctx
  );
  const coldBuf = await coldResp.arrayBuffer();
  await Promise.all(pendingPromises.splice(0));
  assert.strictEqual(coldResp.status, 200);
  assert.strictEqual(coldBuf.byteLength, sampleSegment.length);
  assert.strictEqual(coldResp.headers.get('X-Learnix-Cache'), 'MISS');
  assert.strictEqual(coldResp.headers.get('Content-Type'), 'video/mp2t');
  assert.strictEqual(coldResp.headers.get('Cache-Control'), 'public, max-age=31536000, immutable');
  assert.strictEqual(r2OriginGetCount, 1);

  // Test 3: Warm request by Viewer B (DIFFERENT signature + DIFFERENT expiry + DIFFERENT query string!) -> 200, HIT, STILL 1 R2 GET!
  const warmRespB = await worker.fetch(
    new Request(`https://cdn.learnix.test/s/${expUserB}/${sigUserB}/hls/v2026a/lesson_101/720p/seg_00001.ts?viewer=B`, reqOpts),
    env,
    ctx
  );
  const warmBufB = await warmRespB.arrayBuffer();
  assert.strictEqual(warmRespB.status, 200);
  assert.strictEqual(warmBufB.byteLength, sampleSegment.length);
  assert.strictEqual(warmRespB.headers.get('X-Learnix-Cache'), 'HIT');
  assert.strictEqual(warmRespB.headers.get('X-Learnix-R2-Origin'), '0');
  assert.strictEqual(r2OriginGetCount, 1, 'Viewer B MUST hit shared Edge Cache with 0 extra R2 GETs');

  // Test 4: 100 repeated viewer requests -> 100% HIT, STILL 1 R2 GET!
  for (let i = 0; i < 100; i++) {
    const r = await worker.fetch(
      new Request(`https://cdn.learnix.test/s/${expUserB}/${sigUserB}/hls/v2026a/lesson_101/720p/seg_00001.ts`, reqOpts),
      env,
      ctx
    );
    await r.arrayBuffer();
    assert.strictEqual(r.headers.get('X-Learnix-Cache'), 'HIT');
  }
  assert.strictEqual(r2OriginGetCount, 1, '102 total viewer segment requests must produce ONLY 1 R2 Origin GET');

  // Test 5: Range Request (206 Partial Content) cold -> warm HIT
  const rangeCold = await worker.fetch(
    new Request(`https://cdn.learnix.test/s/${expUserA}/${sigUserA}/hls/v2026a/lesson_101/720p/seg_00001.ts`, {
      headers: { ...reqOpts.headers, Range: 'bytes=0-1023' },
    }),
    env,
    ctx
  );
  const rangeColdBuf = await rangeCold.arrayBuffer();
  await Promise.all(pendingPromises.splice(0));
  assert.strictEqual(rangeCold.status, 206);
  assert.strictEqual(rangeColdBuf.byteLength, 1024);
  assert.strictEqual(rangeCold.headers.get('Content-Range'), `bytes 0-1023/${sampleSegment.length}`);

  const rangeWarm = await worker.fetch(
    new Request(`https://cdn.learnix.test/s/${expUserB}/${sigUserB}/hls/v2026a/lesson_101/720p/seg_00001.ts`, {
      headers: { ...reqOpts.headers, Range: 'bytes=0-1023' },
    }),
    env,
    ctx
  );
  await rangeWarm.arrayBuffer();
  assert.strictEqual(rangeWarm.status, 206);
  assert.strictEqual(rangeWarm.headers.get('X-Learnix-Cache'), 'HIT');

  // Test 6: Versioned .m3u8 playlist gets immutable Cache-Control & exact HLS MIME
  const plResp = await worker.fetch(
    new Request(`https://cdn.learnix.test/s/${expUserA}/${sigUserA}/hls/v2026a/lesson_101/720p/index.m3u8`, reqOpts),
    env,
    ctx
  );
  await plResp.text();
  assert.strictEqual(plResp.status, 200);
  assert.strictEqual(plResp.headers.get('Content-Type'), 'application/vnd.apple.mpegurl; charset=utf-8');
  assert.strictEqual(plResp.headers.get('Cache-Control'), 'public, max-age=31536000, immutable');

  // Test 7: r2.dev host is hard-blocked
  const r2DevResp = await worker.fetch(
    new Request(`https://pub-12345.r2.dev/s/${expUserA}/${sigUserA}/hls/v2026a/lesson_101/720p/seg_00001.ts`, reqOpts),
    env,
    ctx
  );
  assert.strictEqual(r2DevResp.status, 400, 'r2.dev must be rejected');

  console.log('\nALL 7 EDGE CDN VERIFICATION TESTS PASSED!');
  console.log({
    viewerSegmentRequests: 102,
    r2OriginSegmentGets: 1,
    cacheHitRatioPct: '99.02%',
    unauthorizedR2Gets: 0,
    range206Verified: true,
    r2DevBlocked: true,
    r2HeadCallsForRange: r2OriginHeadCount,
  });
}

if (liveUrl) {
  runLiveBenchmark(liveUrl).catch((e) => {
    console.error(e);
    process.exit(1);
  });
} else {
  runLocalVerification().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
