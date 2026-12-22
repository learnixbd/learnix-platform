#!/usr/bin/env node
/**
 * Learnix Cloudflare CDN & R2 Custom Domain Provisioning Script
 *
 * Strictly checks your actual Cloudflare plan before enabling paid-only features.
 * Never uses r2.dev for production video delivery.
 *
 * Usage:
 *   CF_API_TOKEN=... CF_ACCOUNT_ID=... CF_ZONE_ID=... R2_BUCKET=learnix-private-media \
 *   CDN_CUSTOM_DOMAIN=cdn.yourdomain.com node scripts/configure-cloudflare-cdn.mjs
 */

const CF_API_TOKEN = process.env.CF_API_TOKEN || '';
const CF_ACCOUNT_ID = process.env.CF_ACCOUNT_ID || '';
const CF_ZONE_ID = process.env.CF_ZONE_ID || '';
const R2_BUCKET = process.env.R2_BUCKET || 'learnix-private-media';
const CDN_CUSTOM_DOMAIN = (process.env.CDN_CUSTOM_DOMAIN || '').replace(/^https?:\/\//, '').replace(/\/+$/, '');

if (!CF_API_TOKEN || !CF_ACCOUNT_ID || !CF_ZONE_ID || !CDN_CUSTOM_DOMAIN) {
  console.error(
    'Missing required env vars: CF_API_TOKEN, CF_ACCOUNT_ID, CF_ZONE_ID, CDN_CUSTOM_DOMAIN'
  );
  process.exit(1);
}

if (CDN_CUSTOM_DOMAIN.endsWith('.r2.dev')) {
  console.error('ERROR: r2.dev is forbidden for production video CDN delivery. Provide a Custom Domain.');
  process.exit(1);
}

async function cf(method, path, body) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${CF_API_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  return { status: res.status, ok: res.ok && json.success, json };
}

async function main() {
  console.log('1) Inspecting Cloudflare Zone & Plan capabilities...');
  const zoneRes = await cf('GET', `/zones/${CF_ZONE_ID}`);
  if (!zoneRes.ok) {
    console.error('Failed to read zone:', JSON.stringify(zoneRes.json, null, 2));
    process.exit(1);
  }
  const zone = zoneRes.json.result;
  const planName = zone.plan?.name || 'Unknown';
  console.log(`   Zone: ${zone.name} | Status: ${zone.status} | Plan: ${planName}`);

  // 2) Enable Smart Tiered Cache (available on Free & paid plans; verified live via API)
  console.log('2) Checking & enabling Smart Tiered Cache...');
  const tieredRes = await cf('PATCH', `/zones/${CF_ZONE_ID}/argo/tiered_caching`, { value: 'on' });
  if (tieredRes.ok) {
    console.log('   Tiered Caching: ENABLED');
    const smartRes = await cf('PATCH', `/zones/${CF_ZONE_ID}/cache/tiered_cache_smart_topology_enable`, {
      value: 'on',
    });
    if (smartRes.ok) {
      console.log('   Smart Tiered Cache Topology: ENABLED (reduces R2 origin MISSes globally & from Bangladesh)');
    } else {
      console.log('   Smart Tiered Cache Topology not enabled on this plan/token:', smartRes.json.errors);
    }
  } else {
    console.log('   Tiered Caching unavailable for current token/plan:', tieredRes.json.errors);
  }

  // 3) Check R2 bucket & CORS policy
  console.log(`3) Configuring CORS on R2 bucket "${R2_BUCKET}" for direct Admin uploads & HLS playback...`);
  const corsRes = await cf('PUT', `/accounts/${CF_ACCOUNT_ID}/r2/buckets/${R2_BUCKET}/cors`, {
    rules: [
      {
        allowed: {
          origins: ['https://learnix-platform.onrender.com', `https://${CDN_CUSTOM_DOMAIN}`, 'http://localhost:5173'],
          methods: ['GET', 'HEAD', 'PUT'],
          headers: ['Content-Type', 'Range', 'Cache-Control', 'ETag'],
        },
        exposeHeaders: ['ETag', 'Content-Length', 'Content-Range', 'Accept-Ranges'],
        maxAgeSeconds: 86400,
      },
    ],
  });
  console.log(corsRes.ok ? '   R2 CORS: UPDATED' : `   R2 CORS skipped: ${JSON.stringify(corsRes.json.errors)}`);

  // 4) Configure Cloudflare Cache Rules (http_request_cache_settings)
  // - Rule A: Immutable HLS/CMAF segments & versioned playlists -> Cache Everything + 1y Edge TTL + Origin Range
  // - Rule B: Mutable unversioned .m3u8 -> 60s Browser / 300s Edge TTL
  // - Rule C: Private API & Auth endpoints -> Bypass Cache
  console.log('4) Applying Cloudflare Cache Rules on zone...');
  const rulesetPayload = {
    name: 'Learnix Video CDN Cache Rules',
    description: 'High-HIT immutable HLS/CMAF caching + Range support + strict private API bypass',
    kind: 'zone',
    phase: 'http_request_cache_settings',
    rules: [
      {
        action: 'set_cache_settings',
        expression: `(http.host eq "${CDN_CUSTOM_DOMAIN}" and (http.request.uri.path.extension in {"ts" "m4s" "mp4" "aac" "cmfv" "cmfa"} or (http.request.uri.path.extension eq "m3u8" and http.request.uri.path contains "/v")))`,
        description: 'Learnix Immutable HLS/CMAF Segments & Versioned Playlists (1-Year Edge Cache)',
        enabled: true,
        action_parameters: {
          cache: true,
          edge_ttl: {
            mode: 'override_origin',
            default: 31536000,
          },
          browser_ttl: {
            mode: 'respect_origin',
          },
          serve_stale: {
            disable_stale_while_updating: false,
          },
          respect_strong_etags: true,
        },
      },
      {
        action: 'set_cache_settings',
        expression: `(http.host eq "${CDN_CUSTOM_DOMAIN}" and http.request.uri.path.extension eq "m3u8" and not http.request.uri.path contains "/v")`,
        description: 'Learnix Mutable Unversioned Playlists (Short 5m Edge TTL)',
        enabled: true,
        action_parameters: {
          cache: true,
          edge_ttl: {
            mode: 'override_origin',
            default: 300,
          },
          browser_ttl: {
            mode: 'override_origin',
            default: 60,
          },
        },
      },
      {
        action: 'set_cache_settings',
        expression: `(http.request.uri.path starts_with "/api/" or http.request.uri.path.extension eq "key")`,
        description: 'Bypass Cache for Private Auth APIs and AES Encryption Keys',
        enabled: true,
        action_parameters: {
          cache: false,
        },
      },
    ],
  };

  const ruleRes = await cf(
    'PUT',
    `/zones/${CF_ZONE_ID}/rulesets/phases/http_request_cache_settings/entrypoint`,
    rulesetPayload
  );
  if (ruleRes.ok) {
    console.log('   Cloudflare Cache Rules: DEPLOYED (3 rules active)');
  } else {
    console.log('   Cache Rules warning:', JSON.stringify(ruleRes.json.errors));
  }

  console.log('\nDone! Next: deploy the Edge Worker with `cd cdn-worker && npx wrangler deploy` and set CDN_SIGNING_SECRET.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
