# 🎵 Spotify Web App — Reverse Engineering & Clone

> A full reverse-engineered analysis and clean-room blueprint of the [Spotify Web Player](https://open.spotify.com) (`web-player_2026-11-28_1795828063730_cfc0aedb4347`), documented from live DOM/network captures, production JS/CSS bundles, and public API specifications using REA (Reverse Engineering Assistant) tools and browser automation.

## 📋 Project Overview

This project reverse engineers the Spotify Web Player end-to-end across four layers:
1. **UI & Encore Design System** — Layout grid, responsive breakpoints, exact color/typography/spacing/motion tokens, component inventory, icons, accessibility, and 23 live UI screenshots.
2. **API & Network Architecture** — Public Web API v1 (`api.spotify.com/v1`), live-captured first-party endpoints (`apresolve`, `/api/token` TOTP bootstrap, `clienttoken`, `pathfinder/v2/query` persisted GraphQL, `spclient`, `dealer` WebSocket), data models, pagination, rate limits, and error envelopes.
3. **Application Architecture & Workflows** — Tech stack (`React 18.3.1`, `Rspack`, `React Router v6`, `Redux Toolkit`, `Zustand`, `TanStack Query`, `Workbox 7.4.0`), full route map, component tree, 8 user workflows, MSE/EME DRM/Web Audio playback pipeline, and PWA offline behavior.
4. **Master Architecture Blueprint** — Unified developer-ready system architecture, clean-room API mapping, and phased implementation plan to rebuild the full Spotify Web App.

---

## 🔍 How This Was Created

### Methodology & Tooling
1. **REA Setup & Verification:** Verified `rea-agents@6.7.0` (207 MCP tools) registered and healthy in Antigravity.
2. **3-Agent Parallel Swarm:** Spawned three specialized workers (`ui-inspector`, `api-analyst`, `arch-mapper`). After hitting an account quota limit on Claude Opus 4.6, all three workers were seamlessly switched to **Gemini 4 Hydrogen (High)** while preserving their conversation context and completed the full inspection.
3. **Live Inspection & Extraction:**
   - Headless Chromium + Chrome DevTools Protocol (CDP) navigated live `https://open.spotify.com` across multiple routes (`/`, `/search`, `/search/{query}`, `/playlist/{id}`, `/album/{id}`, `/artist/{id}`, `/genre/{id}`) and viewports (`375px` to `1920px`).
   - Extracted live DOM/computed styles via custom Node/Puppeteer scripts ([`extract-design.js`](./extract-design.js), [`extract-deep.js`](./extract-deep.js), [`extract-components.js`](./extract-components.js), [`parse-css.js`](./parse-css.js)).
   - Analyzed live production CSS/JS bundles, `service-worker.feaeb5b4.js`, `manifest-web-player.1609946b.json`, and Pathfinder GraphQL network traffic.
   - Cross-referenced against official Spotify Developer Web API v1 & Web Playback SDK specs.
4. **Master Architecture Synthesis:** Compiled all three domain reports into [`04-master-blueprint.md`](./04-master-blueprint.md) with end-to-end architecture diagrams, state topology, route map, and a clean-room build plan.

---

## 📁 Project Artifacts & File Inventory

```text
spotify-re/
├── README.md                    # Project overview, methodology, file inventory & changelog
├── 01-design-system.md          # Complete Encore Design System, tokens, component specs & accessibility (47.9 KB)
├── 02-api-architecture.md       # Public Web API v1 + live-observed Pathfinder/SPClient/Dealer contracts (56.7 KB)
├── 03-app-architecture.md       # Tech stack, routes, component tree, user flows, MSE/EME audio & PWA (46.0 KB)
├── 04-master-blueprint.md       # Unified full application architecture & clean-room build blueprint
├── screenshots/                 # 23 live UI screenshots across routes, viewports, hover/menu/modal states
├── extract-design.js            # Live computed-style & shell geometry extraction script
├── extract-deep.js              # Deep CSS token, breakpoint, & animation extraction script
├── extract-components.js        # Component variant, ARIA, & tracklist/card extractor
├── parse-css.js                 # Production CSS bundle parser
├── design-data.json             # Raw extracted design metrics
├── deep-design-data.json        # Raw extracted Encore tokens & states
├── components-data.json         # Raw extracted component measurements
└── css-analysis.json            # Parsed production stylesheet summary
```

---

## 📝 Changelog

| Date | Phase | What Changed |
|------|-------|-------------|
| 2026-11-29 | Phase 1 | Initialized `spotify-re/` workspace and verified REA v6.7.0 (207 MCP tools). |
| 2026-11-29 | Phase 1 | Launched 3-agent swarm (`ui-inspector`, `api-analyst`, `arch-mapper`) to reverse engineer `open.spotify.com`. |
| 2026-11-29 | Phase 1 | Switched all 3 swarm workers from Claude Opus 4.6 to Gemini 4 Hydrogen (High) due to quota limits; resumed execution without losing state. |
| 2026-11-29 | Phase 1 | Added Puppeteer extraction scripts (`extract-design.js`, `extract-deep.js`, `extract-components.js`, `parse-css.js`) and captured 23 live screenshots in `screenshots/`. |
| 2026-11-29 | Phase 1 | Generated `01-design-system.md` (47.9 KB), `02-api-architecture.md` (56.7 KB), and `03-app-architecture.md` (46.0 KB) from live DOM, network traffic, and production bundles. |
| 2026-11-29 | Phase 2 | Compiled unified full application architecture and clean-room rebuild plan in `04-master-blueprint.md`. |
| 2026-11-29 | Phase 2 | Updated `README.md` with complete methodology, artifact inventory, and changelog. |
| 2026-11-29 | Phase 3 | Scaffolded Vite + React 18 + TypeScript clone in `spotify-re/app/` (`package.json`, `tsconfig.json`, `vite.config.ts`). |
| 2026-11-29 | Phase 3 | Implemented Encore Design System tokens (`tokens.css`, `globals.css`) and persistent 4-area CSS Grid shell (`GlobalNavBar`, resizable `LeftSidebar`, `MainView`, `RightSidebar`, `NowPlayingBar`). |
| 2026-11-29 | Phase 3 | Built singleton `LocalAudioEngine` (`OfflineAudioContext` stereo PCM WAV synthesis + live `AudioContext -> GainNode -> AnalyserNode` graph) with 18 playable multi-genre tracks & time-synced lyrics (`demoCatalog.ts`). |
| 2026-11-29 | Phase 3 | Built Zustand stores (`usePlayerStore` dual queue, `useLibraryStore` persisted to `localStorage`, `useUIStore`), all core routes (`/`, `/search`, `/playlist/:id`, `/album/:id`, `/artist/:id`, `/track/:id`, `/collection/tracks`, `/genre/:id`, `/lyrics`, `/preferences`, `/user/:username`, `/content-feed`), context menus, and modals. |
| 2026-11-29 | Phase 3 | Verified clean production build (`tsc -b && vite build` passed in 2.08s). |
| 2026-11-29 | Phase 3.5 | Integrated live multi-language Music APIs (`vite.config.ts` proxy for iTunes Search/Lookup + LRCLIB synced lyrics) via `MusicApiService.ts`. |
| 2026-11-29 | Phase 3.5 | Upgraded `LocalAudioEngine.ts`, `HomePage.tsx`, `SearchPage.tsx`, `AlbumPage.tsx`, `ArtistPage.tsx`, and `LyricsPage.tsx` to stream real songs & synced lyrics across languages (Telugu, Hindi, Tamil, English, etc.). |
| 2026-11-29 | Phase 4 | Built production **FastAPI + Python** backend (`spotify-re/backend/`) using `ytmusicapi`, `yt-dlp`, `httpx`, and SQLite (`spotify_re.db`). |
| 2026-11-29 | Phase 4 | Replaced 30s preview clips with **full-length audio streaming** (`GET /api/stream/{video_id}`) supporting HTTP `206 Partial Content` byte-range seeking, full song durations (3–5+ min), live playlists/albums/artists, and SQLite persistence for likes, playlists, and searches. |
| 2026-11-29 | Phase 5 | Rebranded UI and assets to **Verve** (`verve-icon.svg`, `manifest.webmanifest`, `#10b981` emerald palette) with a responsive mobile bottom navigation bar (`MobileBottomNav.tsx`). |
| 2026-11-29 | Phase 5 | Implemented dual-mode **Authentication** (`auth.py`, `useAuthStore.ts`, `AuthModal.tsx`, `supabaseClient.ts`): supports Username/Password, Mobile Number + 6-digit OTP, and Supabase Google OAuth with user-scoped library & playlist isolation. |
| 2026-11-29 | Phase 5 | Added cloud deployment configs (`backend/Dockerfile`, `backend/.env.example`, `app/vercel.json`, `app/.env.example`) for $0 deployment. |
| 2026-11-29 | Phase 6 | Built **Verve Spatial Studio DSP Engine** (`SpatialAudioDSP.ts`, `useAudioProfileStore.ts`, `SpatialAudioPanel.tsx`) featuring HRTF 3D elevation panning, Mid/Side stereo widening, synthetic acoustic room ConvolverNode, 5-band parametric EQ, mastering compressor + brickwall limiter, and highest-bitrate stream prioritization. |
| 2026-11-29 | Phase 7 | Upgraded high-bitrate mobile-data streaming (`abr>=160`), background stream prefetching (`149ms` warm playback), glassmorphic 64px nav/menu bars, GPU-composited scroll & card animations, and verified layout parity with Spotify via REA `capture_browser_scenario`. |

---

## 🛠 Planned Tech Stack for the Clone (`Phase 3`)

- **Framework:** Next.js 14+ / React 18 + TypeScript
- **Styling:** Tailwind CSS + Encore CSS custom properties (`01-design-system.md`)
- **State & Caching:** Zustand (playback/UI stores) + TanStack Query (URI-normalized API cache)
- **Audio & Sync:** Spotify Web Playback SDK (Premium) + HTML5 Audio / Web Audio `AudioContext` fallback
- **Auth & API:** Spotify OAuth 2.0 PKCE + Public Web API v1 (`api.spotify.com/v1`)
- **Offline / PWA:** Workbox caching strategy matching `service-worker.feaeb5b4.js`

---

## ⚖️ Legal Disclaimer

This project is for **educational and personal learning purposes only**. It is not affiliated with, endorsed by, or connected to Spotify AB. All Spotify trademarks, logos, and content belong to their respective owners. Reverse engineering was performed strictly against publicly accessible web client assets and publicly documented APIs.
