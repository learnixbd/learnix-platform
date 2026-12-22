# Learnix — Premium EdTech Learning Platform

A full-stack EdTech platform combining Netflix-grade media discovery, Coursera-style structured curricula, adaptive HLS video streaming, Cloudflare R2 private media delivery, encrypted offline downloads, a timed examination system with analytics, backend-verified coupons, and a dedicated Admin Studio.

## Quick Start

```bash
# 1. Setup & seed backend database
cd backend
npm install
npx prisma generate
npx prisma db push
npm run db:seed

# 2. Install frontend dependencies
cd ../frontend
npm install

# 3. Run both servers (from repo root)
npm run dev:backend   # http://localhost:4000
npm run dev:frontend  # http://localhost:5173
```

See [docs/DEPLOYMENT_AND_R2_GUIDE.md](./docs/DEPLOYMENT_AND_R2_GUIDE.md) for environment configuration, PostgreSQL migration, Cloudflare R2 private bucket setup, and Widevine/Android Keystore security details.
