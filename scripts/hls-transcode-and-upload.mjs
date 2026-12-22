#!/usr/bin/env node
/**
 * Learnix Production HLS / CMAF (fMP4) Multi-Bitrate Transcoder & Cloudflare R2 Uploader
 *
 * Generates keyframe-aligned ABR renditions (360p, 480p, 720p, 1080p) with 4-6s segments,
 * versioned immutable object keys (hls/v<hash>/<lessonId>/...), exact MIME types, and
 * Cache-Control: public, max-age=31536000, immutable.
 *
 * Prerequisites:
 *   - FFmpeg installed on PATH
 *   - Backend dependencies installed (@aws-sdk/client-s3 in backend/node_modules)
 *
 * Usage:
 *   node scripts/hls-transcode-and-upload.mjs \
 *     --input ./raw/lecture01.mp4 \
 *     --lessonId clxyz123 \
 *     --seg 4 \
 *     --format ts \
 *     [--dry-run]
 */

import { spawnSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);

function parseArgs(argv) {
  const args = { seg: 4, format: 'ts', dryRun: false, concurrency: 8 };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--input') args.input = argv[++i];
    else if (a === '--lessonId') args.lessonId = argv[++i];
    else if (a === '--seg') args.seg = Math.max(2, Math.min(10, Number(argv[++i] || 4)));
    else if (a === '--format') args.format = (argv[++i] || 'ts').toLowerCase();
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--concurrency') args.concurrency = Math.max(1, Math.min(16, Number(argv[++i] || 8)));
    else if (a === '--dry-run') args.dryRun = true;
  }
  return args;
}

const RENDITIONS = [
  { name: '360p', width: 640, height: 360, vBitrate: '800k', maxrate: '880k', bufsize: '1600k', aBitrate: '96k' },
  { name: '480p', width: 854, height: 480, vBitrate: '1400k', maxrate: '1540k', bufsize: '2800k', aBitrate: '128k' },
  { name: '720p', width: 1280, height: 720, vBitrate: '2800k', maxrate: '3080k', bufsize: '5600k', aBitrate: '128k' },
  { name: '1080p', width: 1920, height: 1080, vBitrate: '5000k', maxrate: '5500k', bufsize: '10000k', aBitrate: '192k' },
];

function getMimeType(filePath) {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.m3u8')) return 'application/vnd.apple.mpegurl; charset=utf-8';
  if (lower.endsWith('.ts')) return 'video/mp2t';
  if (lower.endsWith('.m4s')) return 'video/iso.segment';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  return 'application/octet-stream';
}

function collectFiles(dir, base = dir) {
  let out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out = out.concat(collectFiles(full, base));
    else out.push({ full, rel: path.relative(base, full).replace(/\\/g, '/') });
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.input || !args.lessonId) {
    console.error('Usage: node scripts/hls-transcode-and-upload.mjs --input <file.mp4> --lessonId <id> [--seg 4|6] [--format ts|fmp4] [--dry-run]');
    process.exit(1);
  }
  if (!fs.existsSync(args.input)) {
    console.error(`Input file not found: ${args.input}`);
    process.exit(1);
  }

  // Compute deterministic content version hash (first 10 hex chars of SHA-256 of file stat + head)
  const stat = fs.statSync(args.input);
  const fd = fs.openSync(args.input, 'r');
  const headBuf = Buffer.alloc(Math.min(65536, stat.size));
  fs.readSync(fd, headBuf, 0, headBuf.length, 0);
  fs.closeSync(fd);
  const versionHash = crypto
    .createHash('sha256')
    .update(headBuf)
    .update(`${stat.size}:${args.seg}:${args.format}`)
    .digest('hex')
    .slice(0, 10);

  const outDir = path.resolve(args.out || path.join(process.cwd(), 'tmp-hls', `${args.lessonId}-v${versionHash}`));
  fs.mkdirSync(outDir, { recursive: true });

  const isFmp4 = args.format === 'fmp4' || args.format === 'cmaf';
  const fps = 30;
  const gop = fps * args.seg; // Exact keyframe alignment across all 4 renditions

  const filterComplex = [
    `[0:v]split=4[v1][v2][v3][v4]`,
    `[v1]scale=w=640:h=360:force_original_aspect_ratio=decrease:force_divisible_by=2[v1out]`,
    `[v2]scale=w=854:h=480:force_original_aspect_ratio=decrease:force_divisible_by=2[v2out]`,
    `[v3]scale=w=1280:h=720:force_original_aspect_ratio=decrease:force_divisible_by=2[v3out]`,
    `[v4]scale=w=1920:h=1080:force_original_aspect_ratio=decrease:force_divisible_by=2[v4out]`,
  ].join(';');

  const ffArgs = [
    '-y',
    '-i', args.input,
    '-filter_complex', filterComplex,
  ];

  RENDITIONS.forEach((r, idx) => {
    const outLabel = `[v${idx + 1}out]`;
    ffArgs.push(
      '-map', outLabel,
      '-map', '0:a:0?',
      `-c:v:${idx}`, 'libx264',
      `-preset`, 'veryfast',
      `-profile:v:${idx}`, idx < 2 ? 'main' : 'high',
      `-crf`, '22',
      `-b:v:${idx}`, r.vBitrate,
      `-maxrate:v:${idx}`, r.maxrate,
      `-bufsize:v:${idx}`, r.bufsize,
      `-r`, String(fps),
      `-g`, String(gop),
      `-keyint_min`, String(gop),
      `-sc_threshold`, '0',
      `-force_key_frames`, `expr:gte(t,n_forced*${args.seg})`,
      `-c:a:${idx}`, 'aac',
      `-b:a:${idx}`, r.aBitrate,
      `-ac`, '2',
      `-ar`, '48000'
    );
  });

  const varStreamMap = RENDITIONS.map((r, idx) => `v:${idx},a:${idx},name:${r.name}`).join(' ');
  ffArgs.push(
    '-f', 'hls',
    '-hls_time', String(args.seg),
    '-hls_playlist_type', 'vod',
    '-hls_flags', 'independent_segments',
    '-master_pl_name', 'master.m3u8',
    '-var_stream_map', varStreamMap
  );

  if (isFmp4) {
    ffArgs.push(
      '-hls_segment_type', 'fmp4',
      '-hls_fmp4_init_filename', 'init.mp4',
      '-hls_segment_filename', path.join(outDir, '%v', 'seg_%05d.m4s')
    );
  } else {
    ffArgs.push(
      '-hls_segment_type', 'mpegts',
      '-hls_segment_filename', path.join(outDir, '%v', 'seg_%05d.ts')
    );
  }

  ffArgs.push(path.join(outDir, '%v', 'index.m3u8'));

  console.log(`[HLS] Packaging ${args.input} -> 360p/480p/720p/1080p (${args.format.toUpperCase()}, ${args.seg}s keyframe-aligned segments)...`);
  const proc = spawnSync('ffmpeg', ffArgs, { stdio: 'inherit' });
  if (proc.error || proc.status !== 0) {
    console.error('FFmpeg failed. Ensure ffmpeg is installed and on PATH.', proc.error || `Exit ${proc.status}`);
    process.exit(1);
  }

  const files = collectFiles(outDir);
  const totalBytes = files.reduce((acc, f) => acc + fs.statSync(f.full).size, 0);
  const r2Prefix = `hls/v${versionHash}/${args.lessonId}`;
  const masterKey = `${r2Prefix}/master.m3u8`;

  console.log(`[HLS] Generated ${files.length} immutable files (${(totalBytes / (1024 * 1024)).toFixed(2)} MB)`);
  console.log(`[HLS] Versioned R2 Manifest Key: ${masterKey}`);

  if (args.dryRun) {
    console.log('[DRY-RUN] Skipping R2 upload. Output directory:', outDir);
    return;
  }

  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const bucketName = process.env.R2_BUCKET_NAME || 'learnix-private-media';

  if (!accountId || !accessKeyId || !secretAccessKey) {
    console.error('Missing R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY env vars for upload.');
    process.exit(1);
  }

  const { S3Client, PutObjectCommand } = require('../backend/node_modules/@aws-sdk/client-s3');
  const s3 = new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
  });

  // Upload segments first, then variant playlists, then master.m3u8 last (atomic publication)
  files.sort((a, b) => {
    const rank = (rel) => (rel === 'master.m3u8' ? 2 : rel.endsWith('.m3u8') ? 1 : 0);
    return rank(a.rel) - rank(b.rel);
  });

  let uploaded = 0;
  let cursor = 0;
  async function worker() {
    while (cursor < files.length) {
      const idx = cursor++;
      const item = files[idx];
      const key = `${r2Prefix}/${item.rel}`;
      const body = fs.readFileSync(item.full);
      await s3.send(
        new PutObjectCommand({
          Bucket: bucketName,
          Key: key,
          Body: body,
          ContentType: getMimeType(item.rel),
          CacheControl: 'public, max-age=31536000, immutable',
        })
      );
      uploaded++;
      if (uploaded % 20 === 0 || uploaded === files.length) {
        console.log(`[R2] Uploaded ${uploaded}/${files.length} immutable objects...`);
      }
    }
  }

  await Promise.all(Array.from({ length: args.concurrency }, () => worker()));
  console.log('\nUpload complete! Register this manifest with your Admin API:');
  console.log(
    JSON.stringify(
      {
        endpoint: `POST /api/admin/lessons/${args.lessonId}/hls-asset`,
        payload: {
          hlsManifestKey: masterKey,
          qualities: ['Auto', '1080p', '720p', '480p', '360p'],
          fileSizeBytes: totalBytes,
        },
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
