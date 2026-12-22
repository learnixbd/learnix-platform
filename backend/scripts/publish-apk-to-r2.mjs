/**
 * Uploads the latest signed Learnix APK to Cloudflare R2 (`releases/Learnix-v<ver>-signed.apk`)
 * and automatically deletes all older APK files under `releases/` from R2.
 *
 * Usage:
 *   node scripts/publish-apk-to-r2.mjs <path-to-signed-apk> <versionName>
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import dotenv from 'dotenv';
import {
  S3Client,
  PutObjectCommand,
  ListObjectsV2Command,
  DeleteObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const apkPath = process.argv[2];
const rawVersion = process.argv[3];

if (!apkPath || !rawVersion) {
  console.error('Usage: node scripts/publish-apk-to-r2.mjs <apkPath> <versionName>');
  process.exit(1);
}

const resolvedApk = path.resolve(apkPath);
if (!fs.existsSync(resolvedApk)) {
  console.error(`APK file not found: ${resolvedApk}`);
  process.exit(1);
}

const accountId = process.env.R2_ACCOUNT_ID;
const accessKeyId = process.env.R2_ACCESS_KEY_ID;
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
const bucketName = process.env.R2_BUCKET_NAME || 'learnix-private-media';

if (!accountId || !accessKeyId || !secretAccessKey) {
  console.error('Missing R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY in backend/.env');
  process.exit(1);
}

const cleanVersion = rawVersion.trim().replace(/^v/i, '');
const objectKey = `releases/Learnix-v${cleanVersion}-signed.apk`;
const fileBuf = fs.readFileSync(resolvedApk);
const sha256 = crypto.createHash('sha256').update(fileBuf).digest('hex');

// Verify APK is a genuine ZIP/APK binary (magic bytes PK\x03\x04)
if (fileBuf.length < 4 || fileBuf[0] !== 0x50 || fileBuf[1] !== 0x4b || fileBuf[2] !== 0x03 || fileBuf[3] !== 0x04) {
  console.error('Refusing to upload: file does not have valid APK/ZIP magic bytes (PK\\x03\\x04).');
  process.exit(1);
}

const client = new S3Client({
  region: 'auto',
  endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId, secretAccessKey },
});

async function main() {
  console.log(`[Learnix Release] Uploading ${path.basename(resolvedApk)} (${(fileBuf.length / (1024 * 1024)).toFixed(2)} MB) -> r2://${bucketName}/${objectKey}`);

  await client.send(
    new PutObjectCommand({
      Bucket: bucketName,
      Key: objectKey,
      Body: fileBuf,
      ContentType: 'application/vnd.android.package-archive',
      ContentLength: fileBuf.length,
      CacheControl: 'no-cache',
      Metadata: {
        version: cleanVersion,
        sha256,
      },
    })
  );

  const head = await client.send(new HeadObjectCommand({ Bucket: bucketName, Key: objectKey }));
  console.log(`[Learnix Release] Verified in R2: ContentLength=${head.ContentLength}, ContentType=${head.ContentType}, SHA256=${sha256}`);

  // Delete all older .apk files under releases/
  let continuationToken;
  const deleted = [];
  do {
    const list = await client.send(
      new ListObjectsV2Command({
        Bucket: bucketName,
        Prefix: 'releases/',
        ContinuationToken: continuationToken,
      })
    );
    for (const obj of list.Contents || []) {
      if (!obj.Key || !obj.Key.toLowerCase().endsWith('.apk')) continue;
      if (obj.Key !== objectKey) {
        await client.send(new DeleteObjectCommand({ Bucket: bucketName, Key: obj.Key }));
        deleted.push(obj.Key);
      }
    }
    continuationToken = list.IsTruncated ? list.NextContinuationToken : undefined;
  } while (continuationToken);

  console.log(`[Learnix Release] Old APKs deleted from R2: ${deleted.length > 0 ? deleted.join(', ') : 'none'}`);
}

main().catch((err) => {
  console.error('[Learnix Release] Failed:', err);
  process.exit(1);
});
