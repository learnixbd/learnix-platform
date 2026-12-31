import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import ffmpeg from 'ffmpeg-static';

const execute = promisify(execFile);

async function main() {
  assert.ok(ffmpeg, 'FFmpeg is required for rendition verification');
  const fixtureDir = await mkdtemp(path.join(os.tmpdir(), 'learnix-playback-test-'));
  process.env.LOCAL_STORAGE_DIR = fixtureDir;
  const { buildVirtualHlsManifest, getOrTranscodeVirtualHlsSegment, VIRTUAL_HLS_ORIGIN } =
    await import('../src/lib/videoRenditions');
  const runFfmpeg = (args: string[]) => execute(ffmpeg!, args, {
    windowsHide: true, maxBuffer: 8 * 1024 * 1024,
  });
  const ticket = {
    lessonId: `playback-test-${Date.now()}`,
    sourceMode: 'LOCAL' as const,
    sourceTarget: 'fixture.mp4',
    durationSec: 18.25,
  };
  const base = `${VIRTUAL_HLS_ORIGIN}/${ticket.lessonId}`;
  try {
    // A locally generated test pattern and constant test tone, no external media.
    await runFfmpeg(['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i',
      'testsrc2=size=854x480:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
      '-t', '18.25', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-movflags', '+faststart', path.join(fixtureDir, ticket.sourceTarget)]);

    const master = await buildVirtualHlsManifest(`${base}/master.m3u8`, ticket);
    assert.ok(master?.includes('variant_480.m3u8'));
    assert.ok(master.includes('variant_144.m3u8'));
    assert.ok(!master.includes('variant_720.m3u8'), 'must not advertise upscaled renditions');
    assert.equal(await buildVirtualHlsManifest(`${base}/variant_1080.m3u8`, ticket), null);
    const variant = await buildVirtualHlsManifest(`${base}/variant_360.m3u8`, ticket);
    const durations = [...variant!.matchAll(/#EXTINF:([\d.]+)/g)].map((match) => Number(match[1]));
    assert.equal(durations.length, 4);
    assert.ok(Math.abs(durations.reduce((a, b) => a + b, 0) - 18.25) < 0.02);
    assert.ok(durations.at(-1)! < 0.5, 'the last short segment must not be artificially extended');

    let previousEnds: number[] | undefined;
    for (const [index, tier] of [360, 144, 480, 360].entries()) {
      const segmentUrl = `${base}/seg_${tier}_${index}.ts`;
      const segment = await getOrTranscodeVirtualHlsSegment(segmentUrl, ticket, true);
      assert.ok(segment);
      assert.ok((await readFile(segment)).byteLength > 188);
      assert.equal(await getOrTranscodeVirtualHlsSegment(segmentUrl, ticket, true), segment);
      const { stdout } = await runFfmpeg(['-hide_banner', '-loglevel', 'error', '-copyts', '-i', segment,
        '-map', '0:v:0', '-map', '0:a:0', '-c', 'copy', '-f', 'framecrc', 'pipe:1']);
      const timebases = new Map<number, number>();
      const starts = [Infinity, Infinity];
      const ends = [-Infinity, -Infinity];
      for (const line of stdout.split(/\r?\n/)) {
        const tb = /^#tb (\d+): (\d+)\/(\d+)/.exec(line);
        if (tb) timebases.set(Number(tb[1]), Number(tb[2]) / Number(tb[3]));
        if (line.startsWith('#') || !line.trim()) continue;
        const [stream, , pts, duration] = line.split(',').map(Number);
        const scale = timebases.get(stream)!;
        starts[stream] = Math.min(starts[stream], pts * scale);
        ends[stream] = Math.max(ends[stream], (pts + duration) * scale);
      }
      console.log(`segment ${index} (${tier}p): video ${starts[0].toFixed(3)}..${ends[0].toFixed(3)}, audio ${starts[1].toFixed(3)}..${ends[1].toFixed(3)}`);
      assert.ok(starts.every(Number.isFinite), 'both audio and video must be present');
      assert.ok(Math.abs(starts[0] - index * 6) < 0.05, 'video PTS must stay on the common timeline');
      assert.ok(Math.abs(starts[0] - starts[1]) < 0.05, 'A/V start skew must stay below 50ms');
      if (previousEnds) {
        assert.ok(Math.abs(starts[0] - previousEnds[0]) < 0.05, 'quality switch must keep video continuous');
        assert.ok(Math.abs(starts[1] - previousEnds[1]) < 0.05, 'quality switch must keep audio continuous');
      }
      previousEnds = ends;
    }
    console.log('PASS: real rendition ladder, cache reuse, partial final segment and A/V timeline across quality switches');
  } finally {
    assert.ok(path.resolve(fixtureDir).startsWith(path.join(os.tmpdir(), 'learnix-playback-test-')));
    await rm(fixtureDir, { recursive: true, force: true });
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
