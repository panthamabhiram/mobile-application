# 🎵 Spotify Web Player (`open.spotify.com`) — Full Master Architecture Blueprint

> **Purpose:** Complete, developer-ready end-to-end application architecture synthesizing live reverse engineering of `https://open.spotify.com` (build `web-player_2026-11-28_1795828063730_cfc0aedb4347`, client version `1.3.13.564.gcfc0aedb4347`), production JS/CSS bundle analysis, live Chrome DevTools Protocol (CDP) network/DOM inspection, and Spotify Public Web API v1 specifications.
>
> **Companion Specifications:**
> - **Design System & UI Handoff:** [`01-design-system.md`](./01-design-system.md) (+ 23 captured screenshots in [`screenshots/`](./screenshots/))
> - **API & Network Contracts:** [`02-api-architecture.md`](./02-api-architecture.md)
> - **App Architecture & Workflows:** [`03-app-architecture.md`](./03-app-architecture.md)

---

## 1. Executive System Architecture

Spotify's Web Player is a **single-page React 18 application** compiled with **Rspack** (`xpui` / `dwp` unified codebase shared with the Chromium Embedded Framework Desktop app). It decouples **long-lived audio, DRM, and real-time sync singletons** from the React route tree so navigating between pages never interrupts playback.

```mermaid
flowchart TB
    subgraph Browser["Client Browser (open.spotify.com)"]
        HTML["HTML Shell<br/>#appServerConfig, #featureFlags,<br/>#remoteConfig, #__CDN_FILE_URLS__"]
        SW["Service Worker (Workbox 7.4.0)<br/>Precache Chunks + CacheFirst Assets + Hybrid API"]

        subgraph ReactApp["React 18.3.1 + React Router v6 SPA"]
            Providers["ProvidersStack (25+ Contexts)<br/>Scroll, LayoutRefs, PiP, Snackbar, VideoPool"]
            Shell["&lt;TR&gt; Persistent Grid Shell<br/>GlobalNavBar | YourLibraryX | MainView | RightSidebar | NowPlayingBar"]
            RTK["Redux Toolkit Store<br/>ui modals, fullscreen, ads, session"]
            Zustand["Zustand Stores<br/>lightweight reactive session/message state"]
            TQ["TanStack Query Cache<br/>URI-normalized server state + optimistic mutations"]
        end

        subgraph Engine["Singleton Media & Sync Engine (Outside React)"]
            PlayerCtrl["PlayerController &amp; Dual Queue<br/>(Explicit Queue + Context Queue)"]
            MSE["MSE + EME Pipeline<br/>MediaSource + Widevine/PlayReady/FairPlay"]
            WebAudio["Web Audio API Graph<br/>AudioContext -> GainNode -> Filters -> Destination"]
            DealerWS["Dealer WebSocket Client<br/>Ping/Pong + Cluster State Sync"]
        end
    end

    subgraph SpotifyCloud["Spotify Backend Planes (Envoy HTTP/2 & HTTP/3)"]
        EdgeAuth["Auth &amp; Edge Bootstrap<br/>apresolve.spotify.com<br/>open.spotify.com/api/token (TOTP)<br/>clienttoken.spotify.com<br/>accounts.spotify.com (OAuth 2.0 PKCE)"]
        Pathfinder["First-Party GraphQL<br/>api-partner.spotify.com/pathfinder/v2/query<br/>(Persisted SHA-256 Queries)"]
        PublicAPI["Public Web API v1<br/>api.spotify.com/v1/*<br/>(REST + JSON)"]
        SPClient["SPClient Microservices<br/>gae2-spclient.spotify.com<br/>(DRM Licenses, RemoteConfig, Lyrics, Connect, UBI Telemetry)"]
        DealerGW["Dealer Real-Time Gateway<br/>wss://gae2-dealer.g2.spotify.com/"]
        CDN["Media &amp; Asset CDNs<br/>open.spotifycdn.com / i.scdn.co / audio-akp-*"]
    end

    HTML --> ReactApp
    SW <--> CDN
    SW <--> PublicAPI
    ReactApp --> TQ
    ReactApp --> RTK
    ReactApp --> Zustand
    TQ <--> Pathfinder
    TQ <--> PublicAPI
    Shell <--> PlayerCtrl
    PlayerCtrl <--> MSE
    MSE --> WebAudio
    PlayerCtrl <--> DealerWS
    DealerWS <--> DealerGW
    MSE <--> SPClient
    MSE <--> CDN
    ReactApp --> EdgeAuth
```

### Evidence Classification Legend
- **Observed (Live / Artifact):** Directly captured from `open.spotify.com` DOM, computed styles, CDP network frames, or shipped Rspack JS/CSS/manifest bundles.
- **Public Contract:** Officially documented Spotify Web API v1 / Web Playback SDK specification.
- **Inferred / Clean-Room Target:** Internal authenticated flows (e.g., Connect state mutation internals) or recommended clone architecture patterns.

---

## 2. Application Shell & Layout Architecture

### 2.1 Root CSS Grid Workspace (`data-testid="root"`)
The shell renders inside `#main > div[data-testid="root"].Root.global-nav.centered-layout` with `#000000` outer canvas, `8px` outer padding, and `8px` `--panel-gap` separating rounded `#121212` cards (`border-radius: 8px`).

```text
+-----------------------------------------------------------------------------+
| [top-banner] (0px default; collapses when no promo banner)                  |
+-----------------------------------------------------------------------------+
| [global-nav] (64px)  Logo | Home (48x48) | Search Pill (474x48) | Auth CTAs |
+-------------------+--------------------------------------+------------------+
| [left-sidebar]    | [main-view]                          | [right-sidebar]  |
| 320px–420px       | 1fr (OverlayScrollbars + sticky bar) | 32px collapsed / |
| YourLibraryX      | <Routes> outlet                      | expanded NPV /   |
| + Resizer handle  |                                      | Queue / Connect  |
+-------------------+--------------------------------------+------------------+
| [now-playing-bar] (72px authenticated player / 66px logged-out gradient)   |
+-----------------------------------------------------------------------------+
```

| Grid Area | Selector / Test ID | Default Dimensions (`1440×900`) | Z-Index | Surface & Radius |
| :--- | :--- | :--- | :--- | :--- |
| `top-banner` | `div` | `1424 × 0px` | — | Transparent when empty |
| `global-nav` | `#global-nav-bar` | `1440 × 64px` (`margin: -8px; padding: 8px`) | `1` (`--top-bar-z-index`) | `#000000`, `0px` |
| `left-sidebar` | `#Desktop_LeftSidebar_Id` | `331–420px × 754px` (resizable) | `4` (`--left-sidebar-grid-area-z-index`) | `#121212`, `8px` |
| `main-view` | `#main-view` / `.main-view-container` | `956–1045px × 754px` (`scroll-timeline: --main-view-scroll`) | `auto` (sticky topbar `1`) | `#121212`, `8px` |
| `right-sidebar` | Right panel rail / expanded panel | `32 × 754px` (stub) or resizable panel | `auto` | `#121212` / `#000000`, `8px` |
| `now-playing-bar` | `aside[data-testid="now-playing-bar"]` | `1424 × 72px` (auth) / `66px` (anon) | `6` | `#181818`/`#000` (auth) or `#af2896 -> #509bf5` (anon), `8px` (Win) / `16px` (macOS) |
| `lyrics-cinema` | `#lyrics-cinema.Root__lyrics-cinema` | Overlays `main-view` + `right-sidebar` | `4` | `#121212`, `8px` |
| Portals / Overlays | `ReactModalPortal`, Tippy, Notistack | Viewport-fixed | Dialog `1050`, Popover `1060`, Toast `1400`, Tooltip/SkipLink `9999` | `#282828` / `#313131` |

### 2.2 Responsive Breakpoint Matrix

| Viewport | `grid-template-columns` | Top Bar & Sidebar Behavior | Shelf / Grid Columns |
| :--- | :--- | :--- | :--- |
| `<= 767px` (Mobile) | `320px` compact / mobile layout | Search collapses to `48×48px` circular button; `Premium/Support/Download` hidden; `+ Create` collapses to `+` icon; bottom banner wraps (`84px`) | 1-col library/browse grids |
| `768px – 1023px` (Tablet) | `320px 1fr 32px` | Search stays circular icon button (`48×48px`); `Install App`, `Sign up`, `Log in` visible | 2-col grids (`<= 991px`) |
| `1024px – 1279px` (Small Desktop) | `320px 1fr 32px` | Full `Search` pill restores; back/forward nav arrows appear (`>= 1024px`); `Premium/Support/Download` visible | 3–4 cards per shelf |
| `1280px – 1440px` (Standard Desktop) | `420px 1fr 32px` | Expanded `420px` default sidebar; `196×251px` cards (5 visible + peek) | 4-col library/browse grids |
| `>= 1920px` (Large Desktop) | `420px 1fr 32px` | Main view expands (`1436px`); 7+ horizontal cards per shelf | 4+ col grids |

---

## 3. Encore Design System Specification

Spotify enforces visual consistency via **Encore** semantic CSS custom properties (`@layer encore`) and scope theme classes (`.encore-dark-theme`, `.encore-bright-accent-set`, `.encore-inverted-light-set`).

### 3.1 Core CSS Design Tokens

```css
:root, .encore-dark-theme {
  /* Surfaces */
  --background-base: #121212;
  --background-highlight: #1f1f1f;
  --background-press: #000000;
  --background-elevated-base: #1f1f1f;
  --background-elevated-highlight: #2a2a2a;
  --background-elevated-press: #191919;
  --background-tinted-base: rgba(255, 255, 255, 0.10);      /* #ffffff1a */
  --background-tinted-highlight: rgba(255, 255, 255, 0.14); /* #ffffff24 */
  --background-tinted-press: rgba(255, 255, 255, 0.21);     /* #ffffff36 */

  /* Typography & Semantic Text */
  --text-base: #ffffff;
  --text-subdued: #b3b3b3;
  --text-bright-accent: #1ed760;
  --text-positive: #1ed760;
  --text-negative: #f3727f;
  --text-warning: #ffa42b;
  --text-announcement: #539df5;

  /* Essentials & Borders */
  --essential-base: #ffffff;
  --essential-subdued: #7c7c7c;
  --essential-bright-accent: #1ed760;
  --decorative-subdued: #292929;

  /* Brand & Component Surfaces */
  --spotify-green: #1db954;
  --spotify-green-bright: #1ed760;
  --spotify-green-hover: #3be477;
  --spotify-green-press: #1abc54;
  --menu-surface: #282828;
  --snackbar-surface: #313131;

  /* Font Stacks */
  --encore-body-font-stack: "SpotifyMixUI", "Helvetica Neue", Helvetica, Arial, sans-serif;
  --encore-title-font-stack: "SpotifyMixUITitle", "Helvetica Neue", Helvetica, Arial, sans-serif;
  --encore-bodyMono-font-stack: "SpotifyMixMono", monospace;

  /* Spacing & Radii */
  --panel-gap: 8px;
  --control-sm: 32px;
  --control-md: 48px;
  --control-lg: 56px;
  --radius-sm: 4px;
  --radius-md: 6px;
  --radius-lg: 8px;
  --radius-pill: 9999px;

  /* Motion */
  --ease-productive: cubic-bezier(0.3, 0, 0, 1);
  --ease-decelerate: cubic-bezier(0, 0, 0.2, 1);
  --ease-accelerate: cubic-bezier(0.8, 0, 1, 1);
}
```

### 3.2 Key Component Specifications

| Component | Exact Geometry | Key Visual & Interaction States |
| :--- | :--- | :--- |
| **Search Pill (`search-input`)** | `474 × 48px`, `radius: 500px`, `padding: 12px 96px 12px 48px` | Idle `#1f1f1f`; Hover `#2a2a2a` + `inset 0 0 0 1px rgba(255,255,255,0.2)`; Focus `#2a2a2a` + `inset 0 0 0 2px #fff`; right slot holds Clear (`×`) + Browse button |
| **Entity Card** | `196 × 251px`, `padding: 12px`, `radius: 6px`, `172×172px` cover (`6px` album/playlist, `50%` artist) | Hover bg `#1f1f1f`; `48×48px` `#1ed760` Play button fades in (`opacity: 0->1`, `translateY(8px->0)`) bottom-right |
| **Category Tile** | `radius: 8px`, `padding: 16px`, `overflow: hidden` | Vibrant solid bg (`#dc148c`, `#006450`, etc.), `24px` `700` title top-left, `100×100px` cover rotated `25deg` bottom-right |
| **Hero Header** | Fluid `clamp(186px, ..., 336px)`, `232×232px` cover (`4px` radius), `96px` `800` `<h1>` | Dynamic `fetchExtractedColors` gradient fading to `#121212` (or full-bleed banner for playlists/artists) |
| **Tracklist Grid (`role="grid"`)** | Playlist 5-col `[index] 16px [first] 4fr [var1] 2fr [var2] 2fr [last] 120px`; Album 3-col; Row `56px` tall, `0 16px` padding | Hover `#ffffff1a` (`4px` radius), index replaced by `16×16` Play triangle, artist `#b3b3b3 -> #fff`, reveals Save `+` & More `•••` |
| **Filter Chips** | `min-height: 32px`, `padding: 4px 12px`, `radius: 9999px` | Unselected `#ffffff1a` on `#fff`; Selected (`aria-checked="true"`) `#ffffff` bg with `#000` text; `48px` fade mask on overflow |
| **Now-Playing Bar** | `72px` height (`54px` compact), `3-col` grid `minmax(0,1fr) auto minmax(max-content,1fr)` | Left: `56×56px` cover + title/artist + `+`; Center: transport (`32×32` white Play circle, `#1db954` active toggles + `4px` dot) + `4px` progress bar (`scaleY(0.5)->1` + `#1db954` + `12px` knob on hover); Right: NPV, Lyrics, Queue, Connect, Mute + `125px` Volume slider, PiP, Fullscreen |
| **Context Menu / Tooltip / Toast** | Menu: `250px` wide `#282828` (`40px` rows); Tippy: `#282828` `4px` radius; Toast: `#313131` bottom-center | `z-index`: Menu `1060`, Dialog `1050` (`#000000b3` backdrop), Toast `1400`, Tooltip `9999` |
| **Skeleton Shimmer** | Matches target row/card box | `::after` sweeping `linear-gradient(90deg, transparent, rgba(255,255,255,0.10), transparent)` over `2s infinite` (`disabled` under `prefers-reduced-motion: reduce`) |

---

## 4. Complete React Component Tree & State Topology

### 4.1 Component Hierarchy (`web-player.05da289c.js`)

```text
<AppRoot>
├── <ReduxProvider store={store}>                  # RTK: ui (modals, fullscreen, history), ads, session
├── <QueryClientProvider client={queryClient}>     # TanStack Query: URI-normalized server cache
└── <Router>                                       # React Router v6 + history.block()
    └── <TR> (Persistent Root Layout Shell)
        ├── <ProvidersStack (25+ memoized providers)>
        │   ├── ScrollContainerProvider            # scrollNodeRef, manual scroll restoration map
        │   ├── LayoutDOMRefsProvider              # landmark & panel refs
        │   ├── PiPInstanceProvider                # Document PiP / Safari PiP / Legacy PiP
        │   ├── SnackbarProvider                   # Toast notifications
        │   └── VideoPlayerPoolProvider            # maxPlayers: 2, exclusivity manager
        └── <div data-testid="root" className="Root global-nav centered-layout">
            ├── <GlobalNavBar>                     # Logo, Home, GlobalSearchBar, Back/Fwd, Account/Auth CTAs
            ├── <LeftSidebarWrapper>               # #Desktop_LeftSidebar_Id + SidebarResizer
            │   └── <Suspense> -> <YourLibraryX>   # Filter chips, Search/Sort, Virtualized Library List
            ├── <MainViewWrapper>                  # #main-view
            │   ├── <TopBar (sticky)>              # Scroll-driven tint + contextual Play button + title
            │   └── <OverlayScrollbars> -> <main>
            │       └── <ErrorBoundary> -> <Suspense> -> <Routes> (Active Page View)
            ├── <RightSidebarWrapper>              # NowPlayingView | QueuePanel | ConnectPicker | BuddyFeed + Resizer
            ├── <NowPlayingBarWrapper>             # <Suspense> -> <NowPlayingBar> (or <SignupBar> if anon)
            └── <Portals>                          # #lyrics-cinema, Video Cinema, ContextMenu, RootDialogs, WatchFeed, PiP
```

### 4.2 Four-Layer State Partitioning

To prevent re-render storms and keep audio glitch-free during route changes:
1. **Layer 1 — Singleton Media & Sync Engine (Outside React):** Holds `MediaSource`, `SourceBuffer`, `MediaKeys` CDM session, `AudioContext`, and the `Dealer` WebSocket. Emits throttled playback snapshots.
2. **Layer 2 — Global Client & UI Store (Redux Toolkit + Zustand):** Manages modal open/close states (`shareDialog`, `deletePlaylistDialog`, `connectDevicePicker`, `artistAboutDialog`, etc.), `fullscreenMode`, sidebar widths, active device, and single-flight auth token refresh mutex.
3. **Layer 3 — Normalized Server Cache (TanStack Query / GraphQL Cache):** Caches entities keyed by canonical Spotify URI (`spotify:track:{id}`, `spotify:playlist:{id}`) so saving a track in Search immediately updates Liked badges in Playlist and NowPlayingBar.
4. **Layer 4 — High-Frequency Tick Isolation:** `ProgressBar` interpolates `progressMs + (Date.now() - syncedAtMs)` locally via `requestAnimationFrame` / short interval without triggering parent re-renders; track rows subscribe strictly to `(trackUri === currentTrackUri)` and `isSaved[trackUri]`; large tracklists use windowed DOM virtualization.

---

## 5. Complete Route & Navigation Architecture

Spotify uses **React Router v6** with `window.history.scrollRestoration = "manual"`. On `POP` navigation (Back/Forward), it polls every `50ms` (up to `3000ms`) until `scrollHeight` stabilizes to restore exact scroll position; on `PUSH`/`REPLACE`, it resets `scrollTop = 0`. Every route loads lazily via `React.lazy` + `<Suspense>` and wraps in a `PageContext` provider for UBI analytics.

| Route | Chunk / Module | Page ID | Rendered View & Behavior |
| :--- | :--- | :--- | :--- |
| `/` & `/home` | `home-v2`, `home-subfeed` | `HOME` | Filter chips (`All`, `Music`, `Podcasts`, `Audiobooks`), shortcuts grid, personalized shelf carousels |
| `/section/:sectionId`, `/view/:viewId` | `home-v2-section`, `BrowsePage` | `HOME_DRILLDOWN` | Full grid "Show all" shelf or editorial view |
| `/search` | `xpui-routes-search` | `SEARCH` | "Browse all" vibrant category tiles + recent searches |
| `/search/:query`, `/search/:query/:category` | `xpui-routes-search` | `SEARCH` | Top Result + 4 Songs + entity carousels; category tabs (`tracks`, `albums`, `artists`, `playlists`, `podcastsAndEpisodes`, `users`, `genres`, `audiobooks`) |
| `/recent-searches` | `xpui-routes-recent-searches` | `SEARCH_RECENT` | Recent search history with clear-all |
| `/playlist/:playlistId/*` | `xpui-routes-playlist` | `PLAYLIST` | Color-extracted hero, action bar, filter/sort, virtualized track table, inline curation/recommendations |
| `/album/:albumId/*`, `/prerelease/:albumId/*` | `xpui-routes-album`, `*-prerelease` | `ALBUM` / `PRERELEASE` | Album header, multi-disc tracklist, copyright footer, artist shelf; or countdown pre-save |
| `/artist/:artistId/*` | `xpui-routes-artist` | `ARTIST` | Overview + nested `discography/:albumType`, `featuring`, `related`, `appears-on`, `playlists`, `discovered-on`, `saved`, `concerts` |
| `/track/:trackId/*` | `xpui-routes-track-v2` | `TRACK` | Track hero, lyrics preview, credits, `more-like-this`, `playlists-with-this-song` |
| `/collection/tracks` | `xpui-routes-collection-songs` | `COLLECTION_SONGS` | **Liked Songs** virtualized table with Date Added & filter/sort |
| `/collection/episodes`, `/collection/local-files` | `xpui-routes-collection-*` | `COLLECTION_*` | Saved podcast episodes; Desktop-only local files |
| `/collection/*` (fallback) | `<Navigate to="/collection/tracks" />` | — | Note: `/collection/playlists\|albums\|artists` moved into `YourLibraryX` sidebar |
| `/genre/:viewId` | `BrowsePage` (`browse-v2`) | `GENRE` | Genre/mood hub (`hub-browse-grid`, `new-releases-page`, `discover-page`, `spotify:page:{id}`) |
| `/show/:showId`, `/episode/:episodeId` | `xpui-routes-show`, `*-episode` | `SHOW` / `EPISODE` | Podcast show & episode views (`chapters-tab`, `transcript-tab`, `dwp-user-comments`) |
| `/user/:username/*` | `xpui-routes-profile` | `PROFILE` | User profile + nested `playlists`, `top/tracks`, `top/artists`, `recently-played-artists`, `following`, `followers` |
| `/preferences` | `xpui-routes-web-settings` | `SETTINGS` | Account, Language, Explicit Content, Playback/Autoplay, Compact Library, Video/Canvas, Social, DSA controls |
| `/lyrics` | `xpui-routes-lyrics` | `LYRICS` | Full-main-view karaoke lyrics colored from album art |
| `/queue`, `/history` | Redirect to `/` + Right Panel trigger | — | Opens Queue or Recently Played in Right Sidebar and navigates main view to `/` |
| `/content-feed`, `/recents` | `dwp-whats-new-feed`, `xpui-routes-recents` | `RECENTS` | What's New release feed; Listening history |
| `/premium`, `/download`, `/new/playlist`, `/blend/*`, `/concerts/*`, `/jam/*` | Dedicated lazy route chunks | Various | Upsells, playlist creator, Blend, Live Events, Jam collaborative sessions |

---

## 6. Dual-API & Real-Time Protocol Architecture

Spotify Web Player operates **two API planes**. Understanding both is critical because third-party clones must use the **Public Web API v1** (while mirroring the caching/batching semantics of Spotify's first-party Pathfinder plane).

### 6.1 First-Party vs. Public Web API Mapping

| Feature Domain | First-Party `open.spotify.com` (Live-Observed) | Public Web API Equivalent (`api.spotify.com/v1`) |
| :--- | :--- | :--- |
| **Auth Bootstrap** | `apresolve.spotify.com` -> `/api/server-time` + `/api/token?totp=...` -> `POST clienttoken.spotify.com/v1/clienttoken` | OAuth 2.0 Authorization Code + PKCE (`GET accounts.spotify.com/authorize` -> `POST accounts.spotify.com/api/token`) |
| **Home & Browse** | `POST /pathfinder/v2/query` (`home`, `browseAll`) | `GET /browse/new-releases`, `GET /browse/categories`, `GET /me/top/{type}`, `GET /me/player/recently-played` |
| **Search** | `POST /pathfinder/v2/query` (`searchDesktop`, `recentSearches`) | `GET /search?q=...&type=track,album,artist,playlist,show,episode,audiobook` |
| **Playlist Read & Mutate** | `fetchPlaylist`, `fetchPlaylistContents`, `playlistPermissions` + `spclient` rootlist | `GET /playlists/{id}`, `GET /playlists/{id}/tracks`, `POST /users/{id}/playlists`, `POST/PUT/DELETE /playlists/{id}/tracks` (`snapshot_id`) |
| **Catalog Entities** | Pathfinder entity queries + `fetchExtractedColors` (dominant hex) | `GET /albums/{id}`, `GET /artists/{id}`, `GET /artists/{id}/top-tracks`, `GET /artists/{id}/albums`, `GET /tracks/{id}`, `GET /shows/{id}`, `GET /episodes/{id}` |
| **Library & Follow** | `spclient` collection/library APIs | `GET/PUT/DELETE /me/tracks`, `/me/albums`, `/me/shows`, `/me/episodes`, `GET/PUT/DELETE /me/following` |
| **Playback & Connect** | `gae2-spclient.spotify.com/connect-state/v1/*` + Widevine license | `GET/PUT /me/player`, `PUT /me/player/play`, `pause`, `next`, `previous`, `seek`, `volume`, `shuffle`, `repeat`, `POST /me/player/queue`, plus **Web Playback SDK** (`spotify-player.js`) |
| **Real-Time Sync** | `wss://gae2-dealer.g2.spotify.com/?access_token=...` (`hm://connect-state/v1/cluster`, `hm://playlist/v2/playlist/{id}`) | Managed internally by Web Playback SDK `player_state_changed` + `PUT /me/notifications/player?connection_id=...` (or polling `GET /me/player`) |

### 6.2 Key API Operational Rules
- **Token Refresh:** Tokens expire in `3600s`. Use a single-flight refresh mutex on `401 Unauthorized`; persist rotated `refresh_token` returned by PKCE refresh responses.
- **Pagination:** Offset-based (`limit` 1–50, `offset` 0-based) for catalogs/playlists/search; Cursor-based (`after`/`before` Unix ms or `after` artist ID) for `recently-played` and `following`.
- **Rate Limits:** Rolling 30-second window. Respect `429 Too Many Requests` + `Retry-After` header; use batch endpoints (`/tracks?ids=...`) and `ETag` (`If-None-Match` -> `304 Not Modified`).
- **Optimistic Playlist Concurrency:** Always attach `snapshot_id` on `PUT` (reorder) and `DELETE` (remove) track requests.

---

## 7. Core End-to-End Workflows

### 7.1 Auth + Playback Bootstrap Sequence

```mermaid
sequenceDiagram
    actor User
    participant SPA as React SPA
    participant Auth as accounts.spotify.com
    participant API as Web API / Pathfinder
    participant Dealer as Dealer WebSocket
    participant Audio as Audio/EME Engine

    User->>SPA: Clicks "Log in"
    SPA->>SPA: Generate code_verifier & S256 code_challenge
    SPA->>Auth: GET /authorize (PKCE + scopes + state)
    Auth-->>SPA: 302 Redirect (?code=...&state=...)
    SPA->>Auth: POST /api/token (code + code_verifier)
    Auth-->>SPA: { access_token, refresh_token, expires_in: 3600 }
    SPA->>API: Hydrate /me, YourLibraryX, Home feed
    SPA->>Dealer: Connect wss://dealer/?access_token=...
    Dealer-->>SPA: Spotify-Connection-Id
    SPA->>API: PUT /me/notifications/player?connection_id=...
    SPA->>Audio: Initialize Player / EME Certificate
```

### 7.2 Summary of Critical User Flows
1. **Search -> Play:** Debounced (`~250–300ms`) input navigates to `/search/{query}` -> TanStack Query fetches results -> clicking Play on a row optimistically highlights track + updates `NowPlayingBar` -> dispatches `PlayerAPI.play` (starts local MSE/EME pipeline if browser is active device, or sends remote Connect command and awaits `Dealer` push).
2. **Dual-Queue Execution:** Playback pulls from **Explicit User Queue** (`next_tracks`, FIFO from "Add to queue") first, then falls back to **Context Queue** (`next_from` playlist/album, respecting Shuffle permutation).
3. **4 Synchronized Playback Surfaces:** `NowPlayingBar` (bottom persistent), `RightSidebar` Now Playing View (cover/Canvas/artist bio/credits/queue), Fullscreen Mode (`requestFullscreen` + `navigator.wakeLock.request("screen")`) & `/lyrics` (`#lyrics-cinema`), and Document Picture-in-Picture (`PiPMiniPlayer`).
4. **Library Save / Follow:** Optimistic TanStack Query cache update + Lottie confetti animation (`plus-selected-confetti-white.json`) -> immediately reflects across tracklist, `YourLibraryX`, and `NowPlayingBar`.
5. **Playlist Curation:** `+ Create` -> `/playlist/{id}` -> inline search/recommendations -> drag-and-drop reorder via `PUT /playlists/{id}/tracks` with `snapshot_id` guard.

---

## 8. Audio Playback & Offline PWA Pipelines

### 8.1 Production Audio Pipeline (Observed in `vendor~web-player.js`)
1. **Resolve & Manifest:** Track URI resolves to file IDs + Seektable manifest (`base_urls`, `_fallbackURLs`, `initialization_template`, `segment_template`, `encryption_infos[]`).
2. **EME DRM Negotiation:** Probes `navigator.requestMediaKeySystemAccess` (`com.widevine.alpha`, `com.microsoft.playready*`, `com.apple.fps.1_0`), caches DRM service certificate (`mediaKeys.setServerCertificate`), binds `MediaKeys` to `<audio>`/`<video>`.
3. **MSE Buffering:** Attaches `new MediaSource()` Object URL, creates `SourceBuffer`, appends init segment + CDN encrypted media chunks, pre-fetches next queued track for gapless playback.
4. **CDM Decryption:** `encrypted` event triggers `MediaKeySession.generateRequest()` -> binary license exchange via `spclient` -> `mediaKeySession.update()` -> protected in-memory decryption to PCM.
5. **Web Audio Post-Processing:** `new AudioContext({ latencyHint: "playback" })` -> `createMediaElementSource(el)` -> `GainNode` (volume, crossfade, loudness normalization) + `webAudioFilter` -> `audioContext.destination`.

### 8.2 Offline & PWA Architecture (Workbox `7.4.0`)
- **Manifest (`manifest-web-player.1609946b.json`):** `display: "standalone"`, `theme_color: "#121212"`, `ovr_scope_extensions: ["*.spotify.com"]` (keeps OAuth redirects inside the installed PWA).
- **Service Worker (`service-worker.feaeb5b4.js`):**
  - **App Shell & Chunks:** Precached (`PrecacheController`) — boots offline.
  - **API Requests:** `NetworkFirst` when `navigator.onLine === true`, switching to **`CacheOnly`** when offline (`maxEntries: 500`).
  - **Fonts & Locales:** `CacheFirst` (`fonts-v1`, `generated-v1`).
  - **Artwork (`i.scdn.co`, `mosaic.scdn.co`, etc.):** `CacheFirst` (`images-v1`, `maxEntries: 300, purgeOnQuotaError: true`).
  - *Boundary:* Encrypted offline audio downloads are restricted to Desktop/Mobile native apps; web offline shows `dwp-offline-empty-state`.

---

## 9. Clean-Room Implementation Blueprint (Building the Clone)

When building our standalone Spotify Web App clone in `spotify-re/app/`, we replicate **100% of Spotify's observable UI, Encore tokens, component hierarchy, route map, and state isolation** while replacing private first-party endpoints (`pathfinder/v2`, `spclient`, raw Widevine) with sanctioned public/clean-room equivalents:

### 9.1 Recommended Clone Tech Stack
- **Framework:** **Next.js 14+ (App Router) or Vite + React 18 + TypeScript** *(Note: SPA shell layout with persistent `NowPlayingBar` outside route views ensures uninterrupted playback across navigation, matching Spotify's `<TR>` shell).*
- **Styling:** **Tailwind CSS + Encore CSS Custom Properties** (`--background-base: #121212`, `--background-highlight: #1f1f1f`, `--essential-bright-accent: #1ed760`, etc.) + `SpotifyMixUI` / `Inter` / `Plus Jakarta Sans` fallback.
- **State & Caching:**
  - **TanStack Query v5** for URI-keyed server state, optimistic track saving, and search debouncing.
  - **Zustand** for `playerStore` (playback state, dual queue, volume, active device, clock sync timestamp) and `uiStore` (sidebar width, active right panel, modals, extracted hero color).
- **Audio & API Integration (Two Supported Modes):**
  1. **Live Spotify Mode (Premium Account):** OAuth 2.0 PKCE (`accounts.spotify.com`) + **Spotify Public Web API v1** (`api.spotify.com/v1`) + official **Spotify Web Playback SDK** (`https://sdk.scdn.co/spotify-player.js`, which encapsulates Widevine DRM + Dealer sync automatically).
  2. **Standalone / Demo Mode (No Premium Required):** Local/mock catalog + HTML5 `<audio>` / Web Audio API `AudioContext` (`GainNode` + `AnalyserNode` for real-time equalizer/progress) + local JSON/IndexedDB persistence for playlists and Liked Songs.

### 9.2 Target Directory Structure (`spotify-re/app/`)

```text
app/
├── src/
│   ├── styles/
│   │   ├── tokens.css              # Exact Encore CSS custom properties & color sets
│   │   └── globals.css             # Grid shell, OverlayScrollbars styling, shimmer keyframes
│   ├── services/
│   │   ├── auth/pkce.ts            # OAuth 2.0 PKCE + single-flight refresh mutex
│   │   ├── api/spotifyClient.ts    # Typed REST v1 client + ETag + 429 Retry-After backoff
│   │   ├── player/AudioEngine.ts   # Singleton Web Playback SDK / HTML5 + Web Audio GainNode
│   │   └── color/extractColor.ts   # Canvas-based dominant hex extractor for hero gradients
│   ├── store/
│   │   ├── usePlayerStore.ts       # Dual queue (explicit + context), shuffle, repeat, clock sync
│   │   └── useUIStore.ts           # Resizable sidebars, right panel mode, modals, context menu
│   ├── components/
│   │   ├── shell/                  # AppShell, GlobalNavBar, LeftSidebar (YourLibraryX), RightSidebar, NowPlayingBar
│   │   ├── cards/                  # EntityCard, ArtistCard, CategoryTile, TopResultCard
│   │   ├── tracklist/              # Virtualized TracklistGrid, TrackRow (hover play + save + more), ExplicitBadge
│   │   ├── overlays/               # ContextMenu, Modal, TippyTooltip, SnackbarToast
│   │   └── common/                 # EncoreButton, FilterChips, SkeletonShimmer, ProgressSlider
│   └── routes/                     # Home, Search, Playlist, Album, Artist, Track, CollectionSongs, Genre, Profile, Preferences, Lyrics
```

### 9.3 Phased Build Roadmap
1. **Foundation & Shell:** Set up Encore CSS tokens, 4-area CSS Grid workspace (`global-nav`, resizable `left-sidebar`, scrollable `main-view`, `right-sidebar`, `now-playing-bar`), and responsive breakpoints.
2. **Core UI Components:** Build `EntityCard`, `ArtistCard`, `CategoryTile`, `FilterChips`, `TracklistGrid` (with row hover reveal), `ContextMenu`, `Modal`, and shimmer skeletons.
3. **State, Routing & Audio Engine:** Wire React Router + manual scroll restoration, `usePlayerStore` (dual queue + 60fps local progress ticker), and singleton `AudioEngine` (Web Playback SDK + HTML5/Web Audio fallback).
4. **Feature Views & API Integration:** Implement Home shelves, debounced Search + category filters, Playlist/Album/Artist hero views with extracted color gradients, `YourLibraryX` filtering, Lyrics view, and Preferences.
5. **Polish & PWA:** Keyboard shortcuts, ARIA roles/focus rings, Lottie save-confetti micro-interactions, and Workbox PWA caching.
