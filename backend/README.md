---
title: Verve Music Backend
emoji: 🎵
colorFrom: green
colorTo: emerald
sdk: docker
app_port: 7860
pinned: false
---

# Verve Music Backend

FastAPI + `ytmusicapi` + `yt-dlp` + `httpx` HTTP 206 streaming backend for [Verve](https://music-app-verve-964u.vercel.app/).

## Health Check
- `GET /` → `{ "status": "ok" }`
- `GET /api/health` → Backend diagnostics
