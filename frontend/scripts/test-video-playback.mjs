import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

const { outputText } = ts.transpileModule(
  readFileSync(new URL('../src/lib/hlsPlayback.ts', import.meta.url), 'utf8'),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } },
);
const { createProtectedHlsLoader, selectHlsQuality } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`
);
const config = { timeout: 1000, loadPolicy: { maxLoadTimeMs: 1000 } };
const context = { url: 'lxe://segment', responseType: 'arraybuffer' };
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('encrypted loader updates the same stats object retained by the ABR engine', async () => {
  const Loader = createProtectedHlsLoader(async () => {
    await delay(30);
    return { data: new ArrayBuffer(30_000) };
  });
  const loader = new Loader();
  const fragmentStats = loader.stats;
  let progressed = false;
  await new Promise((resolve, reject) => loader.load(context, config, {
    onProgress(stats, _context, data) {
      assert.equal(stats, fragmentStats);
      assert.equal(stats.chunkCount, 0);
      assert.equal(data.byteLength, 30_000);
      stats.chunkCount++;
      progressed = true;
    },
    onSuccess(response, stats) {
      assert.equal(progressed, true);
      assert.equal(stats.chunkCount, 1);
      assert.equal(stats, fragmentStats);
      assert.equal(stats.loaded, 30_000);
      assert.equal(stats.total, 30_000);
      assert.ok(stats.loading.end - stats.loading.start >= 25);
      assert.equal(stats.loading.first, stats.loading.start);
      assert.ok(stats.bwEstimate > 0);
      assert.equal(response.data.byteLength, 30_000);
      resolve();
    }, onError: reject, onTimeout: reject,
  }));
});

test('quality switch aborts a request and discards its late response', async () => {
  let success = 0;
  let aborts = 0;
  let signal;
  const Loader = createProtectedHlsLoader(async (_context, abortSignal) => {
    signal = abortSignal;
    await delay(30);
    return { data: new ArrayBuffer(10) };
  });
  const loader = new Loader();
  loader.load(context, config, { onSuccess() { success++; }, onAbort() { aborts++; }, onError() {}, onTimeout() {} });
  await delay(5);
  loader.abort();
  await delay(40);
  assert.equal(signal.aborted, true);
  assert.equal(loader.stats.aborted, true);
  assert.equal(aborts, 1);
  assert.equal(success, 0);
});

test('request timeout fires once and ignores a delayed enclave result', async () => {
  let timeouts = 0;
  let successes = 0;
  const Loader = createProtectedHlsLoader(async () => {
    await delay(30);
    return { data: '' };
  });
  const loader = new Loader();
  loader.load(context, { timeout: 5 }, { onSuccess() { successes++; }, onError() {}, onTimeout() { timeouts++; } });
  await delay(50);
  assert.equal(timeouts, 1);
  assert.equal(successes, 0);
});

test('stream errors retain HTTP status for HLS retry handling', async () => {
  const Loader = createProtectedHlsLoader(async () => {
    throw Object.assign(new Error('Unavailable'), { code: 503 });
  });
  const loader = new Loader();
  await new Promise((resolve, reject) => loader.load(context, config, {
    onSuccess: reject, onTimeout: reject,
    onError(error, receivedContext, _network, stats) {
      assert.equal(error.code, 503);
      assert.equal(receivedContext, context);
      assert.equal(stats, loader.stats);
      resolve();
    },
  }));
});

test('manual quality uses a fixed seamless level; Auto restores ABR without flushing', () => {
  const calls = [];
  const hls = {
    levels: [{ height: 144 }, { height: 720 }],
    set nextLevel(level) { calls.push(['next', level]); },
    set loadLevel(level) { calls.push(['load', level]); },
    set currentLevel(_level) { assert.fail('must not flush the playing fragment'); },
  };
  selectHlsQuality(hls, 1);
  selectHlsQuality(hls, -1);
  selectHlsQuality(hls, 99);
  assert.deepEqual(calls, [['next', 1], ['load', -1]]);
});

test('temporary manifest failure retries within the HLS policy without changing quality', async () => {
  let attempts = 0;
  const Loader = createProtectedHlsLoader(async () => {
    if (++attempts === 1) throw Object.assign(new Error('Busy'), { code: 503 });
    return { data: '#EXTM3U' };
  });
  const loader = new Loader();
  await new Promise((resolve, reject) => loader.load(context, {
    timeout: 1000, loadPolicy: { maxLoadTimeMs: 1000,
      errorRetry: { maxNumRetry: 1, retryDelayMs: 1, maxRetryDelayMs: 1 } },
  }, {
    onSuccess(_response, stats) { assert.equal(stats.retry, 1); resolve(); },
    onError: reject, onTimeout: reject,
  }));
  assert.equal(attempts, 2);
});

test('destroy cancels a scheduled retry and suppresses stale callbacks', async () => {
  let attempts = 0;
  const Loader = createProtectedHlsLoader(async () => {
    attempts++;
    throw Object.assign(new Error('Busy'), { code: 503 });
  });
  const loader = new Loader();
  loader.load(context, { timeout: 1000, maxRetry: 1, retryDelay: 40, maxRetryDelay: 40 }, {
    onSuccess() { assert.fail('destroyed loader completed'); },
    onError() { assert.fail('destroyed loader failed'); }, onTimeout() { assert.fail('destroyed loader timed out'); },
  });
  await delay(5);
  loader.destroy();
  await delay(60);
  assert.equal(attempts, 1);
});
