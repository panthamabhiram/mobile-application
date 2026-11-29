# ☁️ Free-Tier Cloud Deployment Plan — Spotify Web Clone

> **Goal:** Run the React + Vite frontend and FastAPI + Python full-audio backend over HTTPS so it works seamlessly on **mobile** and **laptop** at **$0/month**.

---

## 1. Platform Verdict: Vercel + Railway vs. Better $0 Alternatives

| Layer | Option 1: Vercel + Railway Free | Option 2: Vercel + Hugging Face Spaces (or Render) | Option 3: Vercel + Cloudflare Tunnel (Hybrid) |
| :--- | :--- | :--- | :--- |
| **Frontend** | **Vercel Hobby** ($0 forever) | **Vercel Hobby** ($0 forever) | **Vercel Hobby** ($0 forever) |
| **Backend** | **Railway** ($5 trial for 30 days → **$1/mo free credit**, sleeps when idle, `$0.05/GB` egress) | **HF Spaces Docker** ($0 forever, 2 vCPU / 16 GB RAM, 48h sleep) or **Render Free** ($0, 15m sleep) | **Your PC/Laptop** via `cloudflared` ($0 forever, HTTPS tunnel) |
| **Audio Egress Cost** | Counts against $1/mo cap after trial | **Free** (subject to fair-use) | **Free** (your home broadband) |
| **YouTube `yt-dlp` Reliability** | ⚠️ Datacenter IP may hit bot checks | ⚠️ Datacenter IP may hit bot checks | ✅ **Residential IP — zero datacenter blocks** |
| **Database Persistence** | ⚠️ Ephemeral without paid volume | ⚠️ Ephemeral disk → needs free **Neon/Turso** DB | ✅ Local `spotify_re.db` persists automatically |
| **Runs when Laptop is Off?** | ✅ Yes | ✅ Yes | ❌ Requires host PC awake |

---

## 2. Recommended Architecture (100% Cloud vs. Hybrid)

### Recommended True Cloud ($0/month): **Vercel (Frontend) + Render or HF Spaces (Backend) + Turso/Neon (DB)**
1. **Frontend on Vercel (`vercel.json`):**
   - Builds `spotify-re/app` (`npm run build` → `dist/`).
   - Serves mobile-responsive PWA/SPA globally over HTTPS.
   - Proxies `/api/*` requests to your backend URL (or uses `VITE_API_BASE_URL`).
2. **Backend on Hugging Face Spaces (Docker SDK) or Render Free:**
   - Packages `spotify-re/backend` in a `Dockerfile` (`python:3.11-slim` + `uvicorn` on port `7860` for HF Spaces or `$PORT` for Render).
   - Uses `ENV YT_COOKIES` (optional secret) if cloud IPs ever trigger YouTube bot verification.
3. **Persistent Database on Neon Postgres or Turso ($0 Free Tier):**
   - Replaces local `spotify_re.db` file so liked songs, custom playlists, and recent searches survive container restarts/sleeps.
4. **Mobile UX Upgrades (PWA):**
   - Add `manifest.webmanifest` (`display: standalone`) + mobile bottom-tab navigation (`Home`, `Search`, `Your Library`) + responsive mini-player bar so it feels like a native mobile app when added to Home Screen on iOS/Android.

---

## 3. Step-by-Step Execution Checklist (When Approved)

1. **Mobile Polish & PWA:**
   - Add mobile bottom navigation bar (`<= 767px`) and `manifest.webmanifest` + app icons so you can "Add to Home Screen" on mobile.
   - Support `VITE_API_BASE_URL` cleanly in `MusicApiService.ts` & `useLibraryStore.ts` + add `vercel.json`.
2. **Backend Cloud Readiness:**
   - Create `backend/Dockerfile` + `.dockerignore`.
   - Swap `db.py` to support `DATABASE_URL` (Neon Postgres or Turso) with SQLite fallback for local dev.
   - Add optional `YT_COOKIES` support in `yt-dlp` options to avoid cloud datacenter IP throttling.
   - Add `GET /api/health` keep-alive compatibility (optional free UptimeRobot ping every 14 mins if using Render).
3. **Deploy:**
   - Push `spotify-re` to a GitHub repo.
   - Connect `spotify-re/backend` to **HF Spaces (Docker)** or **Render** (or start `cloudflared` tunnel).
   - Connect `spotify-re/app` to **Vercel**, set backend URL env var, and open the live HTTPS URL on your laptop and mobile!
