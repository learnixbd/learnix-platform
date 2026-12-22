# Learnix — Architecture, Environment, Database & Cloudflare R2 Guide

## 1. System Architecture

Learnix is structured as a modular full-stack platform:

- **`backend/`** — Express + TypeScript + Prisma ORM REST API:
  - JWT access tokens (15m) + rotating hashed refresh tokens stored in `UserSession` with reuse-detection revocation.
  - Role-Based Access Control (`STUDENT`, `ADMIN`, `INSTRUCTOR`).
  - Course catalog, curriculum, reviews, backend-authoritative coupon & checkout engine.
  - Timed examination engine with server-side deadlines, negative marking, Fisher-Yates randomization, and topic analytics.
  - Cloudflare R2 private bucket direct & multipart upload pipeline + short-lived signed playback URLs + AES-128 HLS key delivery + device-bound expiring offline licenses + access audit logging.
- **`frontend/`** — React 19 + Vite + TypeScript + Tailwind CSS v4 + Framer Motion + `hls.js` + Recharts:
  - Netflix-style animated splash screen, hero carousel, horizontal carousels, search & filtering.
  - Custom adaptive HLS video player (`0.1x–2.0x` speeds, quality switcher, Auto quality, subtitles, PiP, fullscreen, landscape lock, double-tap seek, swipe brightness/volume, resume position, auto-play next).
  - Encrypted IndexedDB + Web Crypto AES-256-GCM Offline Vault with pause/resume download manager.
  - Distraction-free timed exam interface, Student Dashboard, and Admin Studio.
- **`android-security/`** — Kotlin Android security modules:
  - `SecureKeystoreManager.kt`: Hardware-backed Android Keystore AES-256-GCM vault.
  - `DrmPlaybackManager.kt`: Media3 / ExoPlayer Widevine DRM & offline license acquisition.
  - `ScreenProtectionHelper.kt`: `FLAG_SECURE` screen capture blocking & root/debugger risk telemetry.

---

## 2. Environment Configuration

Copy `backend/.env.example` to `backend/.env` and `frontend/.env.example` to `frontend/.env`.

Critical production secrets (store exclusively in backend environment variables / secret manager):

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | SQLite (`file:./dev.db`) for local dev, or PostgreSQL URI in production |
| `JWT_ACCESS_SECRET` | 64-byte random hex for short-lived access tokens |
| `JWT_REFRESH_SECRET` | 64-byte random hex for refresh token operations |
| `VIDEO_SIGNING_SECRET` | HMAC secret for short-lived playback stream tokens |
| `OFFLINE_LICENSE_SECRET` | 32-byte hex master key for HKDF offline content keys |
| `R2_ACCOUNT_ID` | Cloudflare account ID |
| `R2_ACCESS_KEY_ID` | Scoped R2 API token access key (Read + Write on private bucket only) |
| `R2_SECRET_ACCESS_KEY` | Scoped R2 API token secret |
| `R2_BUCKET_NAME` | Private Cloudflare R2 bucket name (e.g., `learnix-private-media`) |
| `DRM_LICENSE_SERVER_URL` | Optional licensed Widevine proxy endpoint |

---

## 3. Database Setup & PostgreSQL Migration

### Local Development (SQLite)
```bash
cd backend
npm install
npx prisma generate
npx prisma db push
npm run db:seed
```

### Production (PostgreSQL)
1. In `backend/prisma/schema.prisma`, set `provider = "postgresql"`.
2. Set `DATABASE_URL="postgresql://learnix:STRONG_PASSWORD@db-host:5432/learnix?schema=public&sslmode=require"`.
3. Run production migrations:
```bash
npx prisma migrate deploy
npx prisma generate
```

---

## 4. Cloudflare R2 Integration (Private Bucket Workflow)

1. Create a **private** R2 bucket in the Cloudflare dashboard (do **not** enable public `r2.dev` access).
2. Configure CORS on the private R2 bucket to allow direct browser `PUT` uploads from your Admin Studio origin:
```json
[
  {
    "AllowedOrigins": ["https://admin.learnix.io", "http://localhost:5173"],
    "AllowedMethods": ["PUT", "GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```
3. Create an R2 API Token with **Object Read & Write** scoped exclusively to that bucket and populate `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `R2_BUCKET_NAME` in `backend/.env`.
4. **Upload Flow**:
   - Admin selects a video in Admin Studio -> `POST /api/admin/uploads/presign` (or `/multipart/init` for large files) returns a short-lived signed R2 PUT URL.
   - Browser uploads directly to private R2 with live progress & retry support.
   - Admin attaches the uploaded object -> `POST /api/admin/lessons/:lessonId/attach-video` verifies the object in R2 via `HeadObject` and marks the lesson `READY`.
5. **Secure Playback Flow**:
   - Student requests playback -> `POST /api/video/lessons/:lessonId/authorize`.
   - Backend verifies JWT + active enrollment (or demo flag), logs to `VideoAccessLog`, and returns a short-lived signed R2 URL (`SIGNED_URL_TTL_SECONDS`, default 15m) + signed AES-128 key URL.
   - R2 credentials and permanent object URLs are never exposed to the client.

---

## 5. Running Locally

```bash
# Terminal 1 — Backend API (http://localhost:4000)
npm run dev:backend

# Terminal 2 — Frontend App (http://localhost:5173)
npm run dev:frontend
```
