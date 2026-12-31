# Learnix Production Video Streaming CDN Architecture

## Playback quality behavior

Web and native Android start in **Auto**. The streaming engine chooses an encoded rendition using measured download throughput and available playback buffer. Selecting a resolution fixes that track during the current playback session until the viewer selects Auto or opens another lesson. Web switches after the playing fragment; Android uses a fixed Media3 video track override. Neither operation restarts the video or changes playback speed.

Uploaded multi-rendition HLS is preferred. Existing MP4 lessons use cached server-side HLS transcoding when FFmpeg can read their metadata. Menus show actual manifest tracks; a source with only one encoded track cannot save bandwidth by shrinking its display surface. Without a usable transcoder, MP4 playback remains at its source quality.

Cold transcoding consumes server CPU and can delay startup or a newly requested rendition. For predictable playback under load, prepare and register the multi-rendition HLS asset using the upload workflow below. Fixed high quality still requires enough network throughput; Auto provides the best protection against rebuffering.

Playback regression checks:

```bash
npm --prefix frontend run test:video
npm --prefix backend run test:video
```

The backend check generates a local test pattern and test tone, then verifies real rendition availability, segment cache reuse, short final segments, and A/V timestamps across quality changes. It does not download external media or update database records.

## 1. End-to-End Request Flow (Zero-Proxy Edge Caching)

```
Viewer (Bangladesh / Global)
  │
  ├── 1) Auth & Enrollment Check (Render Backend: https://learnix-platform.onrender.com)
  │      POST /api/video/lessons/:lessonId/authorize   (Cache-Control: private, no-store)
  │      POST /api/video/bsa/unlock                    (Issues signed prefix URL)
  │      -> Returns: https://cdn.<yourdomain>.com/s/<exp>/<sig>/hls/v<hash>/<lessonId>/master.m3u8
  │
  └── 2) Media Delivery (Cloudflare Custom Domain — NEVER r2.dev)
         GET https://cdn.<yourdomain>.com/s/<exp>/<sig>/hls/v<hash>/<lessonId>/720p/seg_00001.ts
           │
           ▼
         Cloudflare Edge Worker (cdn-worker/src/index.ts)
           ├── Step A: Verify HMAC-SHA256(<exp>:<prefix>) BEFORE cache lookup
           │           Invalid / Expired / Ripper UA -> 403 Forbidden (0 R2 Origin GETs)
           ├── Step B: Normalize Cache Key -> https://cdn.<yourdomain>.com/__cache/hls/v<hash>/<lessonId>/720p/seg_00001.ts
           │           (Strips /s/<exp>/<sig>, query strings, cookies, and auth headers)
           ├── Step C: Edge Cache HIT -> Served directly from nearest Cloudflare PoP (0 R2 Origin GETs!)
           └── Step D: Edge Cache MISS -> Single fetch via Private R2 Binding (+ Smart Tiered Cache)
                       Stored with Cache-Control: public, max-age=31536000, immutable
```

### Why Viewer->CDN Requests != CDN->R2 Origin Requests
- **Viewer → Cloudflare CDN**: Every viewer still requests `.ts`/`.m4s` segments from the closest Cloudflare Edge PoP (and from their own browser cache on replay/seek).
- **Cloudflare CDN → R2 Origin**: Only the **first cold request** per immutable segment hits R2 (`X-Learnix-Cache: MISS`, `X-Learnix-R2-Origin: 1`). Every subsequent authorized viewer—even with a different signed token—hits the normalized Edge Cache (`X-Learnix-Cache: HIT`, `X-Learnix-R2-Origin: 0`).

---

## 2. MPEG-TS (`.ts`) vs CMAF / fMP4 (`.m4s` + `init.mp4`)

| Metric | MPEG-TS (`.ts`) | CMAF / fMP4 (`.m4s` + `init.mp4`) |
|---|---|---|
| Container Overhead | ~5–8% transport packet overhead | ~1–2% overhead (smaller segments for Bangladesh mobile data) |
| Device Compatibility | Universal (all iOS, Android, Safari, Chrome, legacy TVs) | Modern iOS 10+, Android ExoPlayer, Chrome/Firefox/Edge via `hls.js` |
| Extra Request per Rendition | None | +1 `init.mp4` request (100% immutable & cached) |
| Recommendation | Default (`--format ts`) for maximum legacy device reach | Use `--format fmp4` for lower bandwidth cost & faster modern startup |

### Segment Duration (4s vs 6s)
- **4 seconds (default)**: Faster Time-to-First-Frame and quicker ABR downgrade when a Bangladesh 4G/3G connection drops; 15 segments/min.
- **6 seconds (`--seg 6`)**: 33% fewer HTTP requests (10 segments/min) with slightly higher startup buffer; ideal for long 60+ minute lecture videos once CDN HIT ratio is warm.

---

## 3. Deployment Checklist

1. **Bind Custom Domain to Cloudflare** (never `r2.dev`).
2. **Configure Cloudflare Zone (Smart Tiered Cache + Cache Rules + R2 CORS)**:
   ```bash
   CF_API_TOKEN=<zone+r2-token> CF_ACCOUNT_ID=<acct> CF_ZONE_ID=<zone> \
   R2_BUCKET=learnix-private-media CDN_CUSTOM_DOMAIN=cdn.yourdomain.com \
   node scripts/configure-cloudflare-cdn.mjs
   ```
3. **Deploy Cloudflare Edge Worker**:
   - Edit `cdn-worker/wrangler.toml` and uncomment `routes = [{ pattern = "cdn.yourdomain.com", custom_domain = true }]`.
   - Run:
     ```bash
     cd cdn-worker
     npx wrangler secret put CDN_SIGNING_SECRET
     npx wrangler deploy
     ```
4. **Set Render Backend Environment Variables**:
   - `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME=learnix-private-media`
   - `CDN_STREAM_DOMAIN=cdn.yourdomain.com`
   - `CDN_SIGNING_SECRET=<same 64-char secret set in wrangler>`
   - `CDN_TOKEN_TTL_SECONDS=3600`
5. **Transcode & Upload Multi-Bitrate HLS/CMAF Video**:
   ```bash
   node scripts/hls-transcode-and-upload.mjs --input ./lecture.mp4 --lessonId <lessonId> --seg 4 --format ts
   ```
6. **Verify Live Cache HIT / MISS & R2 Offload**:
   ```bash
   node scripts/benchmark-cdn.mjs --url "https://cdn.yourdomain.com/s/<exp>/<sig>/hls/v<ver>/<lessonId>/720p/seg_00001.ts"
   ```
