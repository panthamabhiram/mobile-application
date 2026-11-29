# Spotify Web App — API & Network Architecture

> **Evidence Classification Notice**
> This specification synthesizes three distinct tiers of evidence so a developer can rebuild the complete client-server contract accurately:
> 1. **Public Web API Specification (`api.spotify.com/v1`)** — Documented official REST endpoints, OAuth 2.0 flows, schemas, rate limits, and error structures from [Spotify for Developers](https://developer.spotify.com/documentation/web-api).
> 2. **Live-Observed Web Player Network Evidence (`open.spotify.com`)** — Directly captured via headless Chromium (`HeadlessChrome/157.0.0.0`) + Chrome DevTools Protocol (CDP) against `https://open.spotify.com/` (web player build `1.3.13.564.gcfc0aedb4347`, captured 2026-11-29).
> 3. **Reverse-Engineered / Inferred Internal Architecture** — Established internal protocols (e.g., authenticated `dealer` WebSocket Connect sync, `spclient` lyrics/metadata, and frontend state management patterns) inferred from documented SDKs, runtime inspection, and protocol analysis.

---

## 1. Dual-API Architecture Overview

A developer inspecting `open.spotify.com` discovers that Spotify operates **two distinct API planes**:

1. **Official Public Web API (`https://api.spotify.com/v1`)** — Standard REST + JSON endpoints authorized via OAuth 2.0 (`accounts.spotify.com`). Used by third-party integrations, Web Playback SDK apps, and public-contract equivalents of all core Spotify features.
2. **First-Party Web Player Plane (Observed Live on `open.spotify.com`)** — An internal GraphQL + microservice gateway architecture designed for low-latency UI hydration, anti-abuse protection, and real-time multi-device sync:
   - **Access Point Resolver:** `https://apresolve.spotify.com/`
   - **Web Session Token Issuer:** `https://open.spotify.com/api/token` & `https://open.spotify.com/api/server-time`
   - **Client Token Service:** `https://clienttoken.spotify.com/v1/clienttoken`
   - **Pathfinder GraphQL Gateway:** `https://api-partner.spotify.com/pathfinder/v2/query` (persisted SHA-256 GraphQL queries)
   - **SPClient Microservice Gateway:** `https://gae2-spclient.spotify.com` / `https://spclient.wg.spotify.com` (remote config, Widevine DRM licensing, telemetry, lyrics, Connect state)
   - **Dealer Real-Time Gateway:** `wss://gae2-dealer.g2.spotify.com/` / `wss://dealer.spotify.com/`

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                         Spotify Web Player (SPA)                           │
│   open.spotify.com  │  React + React Router  │  Web Playback SDK / EME     │
└───────┬───────────────────────┬──────────────────────────┬─────────────────┘
        │                       │                          │
        ▼                       ▼                          ▼
┌───────────────┐    ┌─────────────────────┐    ┌──────────────────────────┐
│  Auth & Edge  │    │  Data & Catalog API │    │  Real-Time & Playback    │
├───────────────┤    ├─────────────────────┤    ├──────────────────────────┤
│ apresolve     │    │ Public REST v1:     │    │ Dealer WebSocket:        │
│ open/api/token│    │  api.spotify.com/v1 │    │  dealer.spotify.com      │
│ clienttoken   │    │                     │    │  gae2-dealer.g2...       │
│ accounts.     │    │ First-Party GraphQL:│    │                          │
│  spotify.com  │    │  api-partner.../    │    │ SPClient / Widevine:     │
│               │    │   pathfinder/v2     │    │  gae2-spclient...        │
└───────────────┘    └─────────────────────┘    └──────────────────────────┘
```

---

## 2. Authentication & Token Lifecycle

### 2.1 OAuth 2.0 Authorization Code Flow with PKCE (Public Web API)

Recommended by Spotify for Single Page Applications (SPAs) and public clients where a `client_secret` cannot be stored safely (replaces the deprecated Implicit Grant Flow).

#### Lifecycle Sequence

```text
Client (SPA)                       accounts.spotify.com                 api.spotify.com/v1
     │                                      │                                   │
     ├─ 1. Generate code_verifier (43-128)  │                                   │
     ├─ 2. code_challenge =                 │                                   │
     │     base64url(SHA256(code_verifier)) │                                   │
     │                                      │                                   │
     ├─ 3. GET /authorize ─────────────────►│                                   │
     │     ?client_id&response_type=code    │                                   │
     │     &redirect_uri&scope              │                                   │
     │     &code_challenge_method=S256      │                                   │
     │     &code_challenge&state            │                                   │
     │                                      │                                   │
     │◄─ 4. 302 Redirect to redirect_uri ───┤                                   │
     │     ?code=<auth_code>&state=<state>  │                                   │
     │                                      │                                   │
     ├─ 5. POST /api/token ────────────────►│                                   │
     │     grant_type=authorization_code    │                                   │
     │     &code&redirect_uri&client_id     │                                   │
     │     &code_verifier                   │                                   │
     │                                      │                                   │
     │◄─ 6. 200 OK { access_token,          │                                   │
     │     token_type, expires_in,          │                                   │
     │     refresh_token, scope } ──────────┤                                   │
     │                                      │                                   │
     ├─ 7. API Requests (Bearer token) ────────────────────────────────────────►│
     │◄─ 8. 401 Unauthorized (token expired) ───────────────────────────────────┤
     │                                      │                                   │
     ├─ 9. POST /api/token ────────────────►│                                   │
     │     grant_type=refresh_token         │                                   │
     │     &refresh_token&client_id         │                                   │
     │◄─ 10. 200 OK { new access_token,     │                                   │
     │      new refresh_token (rotate!) } ──┤                                   │
```

#### Step 1: PKCE Cryptographic Parameters
- **`code_verifier`**: High-entropy cryptographic random string of `43` to `128` characters from `[A-Z, a-z, 0-9, _, ., -, ~]`. Stored temporarily in `localStorage` or `sessionStorage`.
- **`code_challenge`**: Base64URL-encoded (without `=` padding) SHA-256 digest of `code_verifier`.
- **`code_challenge_method`**: Must be `"S256"`.

#### Step 2: User Authorization Request
- **Endpoint:** `GET https://accounts.spotify.com/authorize`
- **Query Parameters:**

| Parameter | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `client_id` | `string` | Yes | Application Client ID from Spotify Developer Dashboard. |
| `response_type` | `string` | Yes | Must be `"code"`. |
| `redirect_uri` | `string` | Yes | Exact match to an allowlisted redirect URI in app settings. |
| `code_challenge_method` | `string` | Yes | `"S256"`. |
| `code_challenge` | `string` | Yes | Base64URL(SHA-256(`code_verifier`)). |
| `state` | `string` | Recommended | Opaque CSRF protection token verified on callback. |
| `scope` | `string` | Optional | Space-separated list of OAuth scopes (e.g., `user-read-private streaming`). |
| `show_dialog` | `boolean` | Optional | Forces consent screen even if previously approved (`true` / `false`). |

#### Step 3: Authorization Code Exchange
- **Endpoint:** `POST https://accounts.spotify.com/api/token`
- **Headers:** `Content-Type: application/x-www-form-urlencoded`
- **Form Body Parameters:**

| Parameter | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `grant_type` | `string` | Yes | `"authorization_code"` |
| `code` | `string` | Yes | Authorization code returned in callback query string. |
| `redirect_uri` | `string` | Yes | Exact URI used in `/authorize`. |
| `client_id` | `string` | Yes | Application Client ID (no `client_secret` in PKCE public clients). |
| `code_verifier` | `string` | Yes | Original plaintext verifier from Step 1. |

- **Response (`200 OK`, `application/json`):**
```json
{
  "access_token": "BQD...",
  "token_type": "Bearer",
  "scope": "user-read-private user-read-email streaming",
  "expires_in": 3600,
  "refresh_token": "AQA..."
}
```

#### Step 4: Token Refresh Flow
- **Endpoint:** `POST https://accounts.spotify.com/api/token`
- **Headers:** `Content-Type: application/x-www-form-urlencoded`
- **Form Body Parameters:**
  - `grant_type`: `"refresh_token"`
  - `refresh_token`: Previously issued refresh token.
  - `client_id`: Application Client ID (required for PKCE; confidential server-side apps instead send `Authorization: Basic base64(client_id:client_secret)`).
- **Important PKCE Rotation Rule:** For PKCE clients, a refresh response may return a **new `refresh_token`** and invalidate the old one. Clients must persist the new `refresh_token` if present.

#### Standard Authorization Code Flow (Server-Side / Confidential Client) & Client Credentials Flow
- **Confidential Authorization Code:** Identical `/authorize` and `/api/token` endpoints without `code_challenge`/`code_verifier`; authenticates `/api/token` using `Authorization: Basic <base64(client_id:client_secret)>`.
- **Client Credentials Flow (Server-to-Server, no user context):**
  - `POST https://accounts.spotify.com/api/token`
  - Header: `Authorization: Basic <base64(client_id:client_secret)>`, `Content-Type: application/x-www-form-urlencoded`
  - Body: `grant_type=client_credentials`
  - Returns `{ "access_token", "token_type": "Bearer", "expires_in": 3600 }` (no `refresh_token`; cannot access `/me` or private user data).

### 2.2 OAuth 2.0 Permission Scopes

| Category | Scope | Capabilities Unlocked |
| :--- | :--- | :--- |
| **Playback** | `streaming` | Web Playback SDK browser audio streaming (**Premium required**). |
| | `app-remote-control` | Remote control of Spotify native iOS/Android app. |
| | `user-read-playback-state` | Read active device, playback state, current track, and queue. |
| | `user-modify-playback-state` | Play, pause, skip, seek, shuffle, repeat, volume, transfer, queue add. |
| | `user-read-currently-playing` | Read currently playing track/episode and queue. |
| **Users** | `user-read-private` | Read subscription tier (`product`), `country`, `explicit_content`, `display_name`. |
| | `user-read-email` | Read user's email address via `GET /me`. |
| **Library** | `user-library-read` | Read saved tracks, albums, shows, episodes, audiobooks. |
| | `user-library-modify` | Save/remove tracks, albums, shows, episodes, audiobooks. |
| **Playlists** | `playlist-read-private` | Read user's private playlists. |
| | `playlist-read-collaborative` | Include collaborative playlists in listings. |
| | `playlist-modify-public` | Create/edit/follow/unfollow public playlists. |
| | `playlist-modify-private` | Create/edit/follow/unfollow private playlists. |
| **Follow** | `user-follow-read` | Check and list followed artists and users. |
| | `user-follow-modify` | Follow/unfollow artists and users. |
| **History & Top** | `user-read-recently-played` | Read recently played tracks (`GET /me/player/recently-played`). |
| | `user-top-read` | Read top artists and tracks (`GET /me/top/{type}`). |
| | `user-read-playback-position` | Read podcast episode `resume_point` positions. |
| **Images** | `ugc-image-upload` | Upload custom playlist cover images (`PUT /playlists/{id}/images`). |

### 2.3 First-Party Web Player Session & Anti-Abuse Auth (Live-Observed)

When `open.spotify.com` boots (even before user login), it executes a three-step internal bootstrap observed directly in live traffic:

1. **Access Point Discovery**
   - `GET https://apresolve.spotify.com/?type=dealer-g2&type=spclient`
   - Response (`200 OK`):
     ```json
     {
       "dealer-g2": ["gae2-dealer.g2.spotify.com:443"],
       "spclient": ["gae2-spclient.spotify.com:443"]
     }
     ```
2. **TOTP-Signed Ephemeral/Session Access Token**
   - `GET https://open.spotify.com/api/server-time` -> Server epoch synchronization (25-byte JSON payload) to prevent TOTP clock drift.
   - `GET https://open.spotify.com/api/token?reason=init&productType=web-player&totp=386698&totpServer=386698&totpVer=61`
   - Observed Response (`200 OK`):
     ```json
     {
       "clientId": "d8a5ed958d274c2e8ee717e6a4b0971d",
       "accessToken": "<144-char bearer token>",
       "accessTokenExpirationTimestampMs": 1795933536000,
       "isAnonymous": true,
       "_notes": "..."
     }
     ```
   - *Note:* When authenticated with `sp_dc` / session cookies, `/api/token` issues a full authenticated session token instead of an anonymous token.
3. **Client Token Acquisition (`clienttoken.spotify.com`)**
   - `POST https://clienttoken.spotify.com/v1/clienttoken`
   - Observed Request Body:
     ```json
     {
       "client_data": {
         "client_version": "1.3.13.564.gcfc0aedb4347",
         "client_id": "d8a5ed958d274c2e8ee717e6a4b0971d",
         "js_sdk_data": {
           "device_brand": "unknown",
           "device_model": "unknown",
           "os": "windows",
           "os_version": "NT 10.0",
           "device_id": "8529bed4-0933-4de1-8e34-69dec0ba1363",
           "device_type": "computer"
         }
       }
     }
     ```
   - Observed Response (`200 OK`):
     ```json
     {
       "response_type": "RESPONSE_GRANTED_TOKEN_RESPONSE",
       "granted_token": {
         "token": "<372-char client-token>",
         "expires_after_seconds": 1209600,
         "refresh_after_seconds": 1166400,
         "domains": [{ "domain": "spotify.com" }]
       }
     }
     ```
   - Sent on subsequent Pathfinder and SPClient requests via the `client-token` HTTP header.

---

## 3. Official Public Web API Endpoints (`https://api.spotify.com/v1`)

All endpoints below share the base URL `https://api.spotify.com/v1` and require `Authorization: Bearer <access_token>`.

### 3.1 Authentication Endpoints (`https://accounts.spotify.com`)

| Method | Path | Purpose | Content-Type / Auth |
| :--- | :--- | :--- | :--- |
| `GET` | `/authorize` | User login & OAuth consent redirect | Query params (`client_id`, `response_type=code`, `redirect_uri`, `code_challenge`, `code_challenge_method=S256`, `scope`, `state`) |
| `POST` | `/api/token` | Exchange `code` or `refresh_token`, or `client_credentials` | `application/x-www-form-urlencoded` (+ Basic auth if confidential) |

### 3.2 Browse & Categories

| Method | Path | Query Parameters | Scope | Response Shape |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/browse/new-releases` | `limit` (1–50, def 20), `offset` (def 0) | None | `{ albums: PagingObject<SimplifiedAlbum> }` |
| `GET` | `/browse/categories` | `locale` (ISO 639-1 + `_` + ISO 3166-1), `limit` (1–50, def 20), `offset` | None | `{ categories: PagingObject<CategoryObject> }` |
| `GET` | `/browse/categories/{category_id}` | `locale` | None | `CategoryObject` (`href`, `icons[]`, `id`, `name`) |
| `GET` | `/browse/categories/{category_id}/playlists` | `limit` (1–50), `offset` | None | `{ message?: string, playlists: PagingObject<SimplifiedPlaylist> }` *(Note: Spotify deprecated several editorial browse endpoints such as `/browse/featured-playlists` and `/browse/categories/{id}/playlists` for new third-party apps; check developer app quota status.)* |
| `GET` | `/browse/featured-playlists` | `locale`, `limit` (1–50), `offset` | None | `{ message: string, playlists: PagingObject<SimplifiedPlaylist> }` *(Deprecated for new integrations)* |
| `GET` | `/markets` | — | None | `{ markets: string[] }` (ISO 3166-1 alpha-2 codes) |

### 3.3 Search

| Method | Path | Query Parameters | Scope | Response Shape |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/search` | `q` (**required**, query string supporting field filters `album:`, `artist:`, `track:`, `year:`, `genre:`, `tag:new`, `tag:hipster`, boolean `NOT`/`OR`), `type` (**required**, CSV of `album`, `artist`, `playlist`, `track`, `show`, `episode`, `audiobook`), `market`, `limit` (0–50, def 20 per type), `offset` (0–1000, def 0), `include_external` (`audio`) | None | Object keyed by pluralized types: `{ tracks?: Paging<Track>, albums?: Paging<SimplifiedAlbum>, artists?: Paging<Artist>, playlists?: Paging<SimplifiedPlaylist>, shows?: Paging<SimplifiedShow>, episodes?: Paging<SimplifiedEpisode>, audiobooks?: Paging<SimplifiedAudiobook> }` |

### 3.4 Player & Spotify Connect *(All control actions require Spotify Premium)*

| Method | Path | Query Params / Body | Scope | Success Status / Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/me/player` | Query: `market`, `additional_types` (`track,episode`) | `user-read-playback-state` | `200 OK`: `PlaybackStateObject` (`device`, `repeat_state`, `shuffle_state`, `context`, `timestamp`, `progress_ms`, `is_playing`, `item`, `currently_playing_type`, `actions`) or `204 No Content` if no active device |
| `PUT` | `/me/player` | Body: `{ "device_ids": ["<id>"], "play"?: boolean }` (Transfer Playback; array max length 1) | `user-modify-playback-state` | `204 No Content` |
| `GET` | `/me/player/devices` | — | `user-read-playback-state` | `200 OK`: `{ devices: DeviceObject[] }` |
| `GET` | `/me/player/currently-playing` | Query: `market`, `additional_types` | `user-read-currently-playing` | `200 OK`: `CurrentlyPlayingObject` or `204 No Content` |
| `PUT` | `/me/player/play` | Query: `device_id?`<br>Body: `{ "context_uri"?: string, "uris"?: string[], "offset"?: { "position": int } \| { "uri": string }, "position_ms"?: int }` *(Note: `context_uri` and `uris` are mutually exclusive)* | `user-modify-playback-state` | `204 No Content` |
| `PUT` | `/me/player/pause` | Query: `device_id?` | `user-modify-playback-state` | `204 No Content` |
| `POST` | `/me/player/next` | Query: `device_id?` | `user-modify-playback-state` | `204 No Content` |
| `POST` | `/me/player/previous` | Query: `device_id?` | `user-modify-playback-state` | `204 No Content` |
| `PUT` | `/me/player/seek` | Query: `position_ms` (**required**, >= 0), `device_id?` | `user-modify-playback-state` | `204 No Content` |
| `PUT` | `/me/player/repeat` | Query: `state` (**required**: `"track"` \| `"context"` \| `"off"`), `device_id?` | `user-modify-playback-state` | `204 No Content` |
| `PUT` | `/me/player/volume` | Query: `volume_percent` (**required**, `0`–`100`), `device_id?` | `user-modify-playback-state` | `204 No Content` |
| `PUT` | `/me/player/shuffle` | Query: `state` (**required**, `true` \| `false`), `device_id?` | `user-modify-playback-state` | `204 No Content` |
| `GET` | `/me/player/recently-played` | Query: `limit` (1–50, def 20), `after` (Unix ms), `before` (Unix ms) — *`after` & `before` are mutually exclusive; rolling cap of 50 tracks* | `user-read-recently-played` | `200 OK`: `CursorPagingObject<PlayHistoryObject>` |
| `GET` | `/me/player/queue` | — | `user-read-currently-playing` or `user-read-playback-state` | `200 OK`: `{ currently_playing: Track \| Episode \| null, queue: Array<Track \| Episode> }` |
| `POST` | `/me/player/queue` | Query: `uri` (**required**, track or episode URI), `device_id?` | `user-modify-playback-state` | `204 No Content` |

### 3.5 Library & Following

| Method | Path | Params / Body | Scope | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/me/tracks` | Query: `market`, `limit` (1–50, def 20), `offset` | `user-library-read` | `PagingObject<SavedTrackObject>` (`{ added_at, track }`) |
| `PUT` | `/me/tracks` | Query/Body: `ids` (max 50) or `{ "ids": [...] }` | `user-library-modify` | `200 OK` |
| `DELETE` | `/me/tracks` | Query/Body: `ids` (max 50) or `{ "ids": [...] }` | `user-library-modify` | `200 OK` |
| `GET` | `/me/tracks/contains` | Query: `ids` (**required**, CSV max 50) | `user-library-read` | `boolean[]` |
| `GET` | `/me/albums` | Query: `limit` (1–50, def 20), `offset`, `market` | `user-library-read` | `PagingObject<SavedAlbumObject>` (`{ added_at, album }`) |
| `PUT` | `/me/albums` | Query/Body: `ids` (max 20) or `{ "ids": [...] }` | `user-library-modify` | `200 OK` |
| `DELETE` | `/me/albums` | Query/Body: `ids` (max 20) or `{ "ids": [...] }` | `user-library-modify` | `200 OK` |
| `GET` | `/me/albums/contains` | Query: `ids` (CSV max 20) | `user-library-read` | `boolean[]` |
| `GET` | `/me/shows` | Query: `limit` (1–50, def 20), `offset` | `user-library-read` | `PagingObject<SavedShowObject>` |
| `PUT` / `DELETE` | `/me/shows` | Query: `ids` (CSV max 50) | `user-library-modify` | `200 OK` |
| `GET` | `/me/shows/contains` | Query: `ids` (CSV max 50) | `user-library-read` | `boolean[]` |
| `GET` | `/me/episodes` | Query: `market`, `limit` (1–50), `offset` | `user-library-read` | `PagingObject<SavedEpisodeObject>` |
| `PUT` / `DELETE` | `/me/episodes` | Query/Body: `ids` (max 50) | `user-library-modify` | `200 OK` |
| `GET` | `/me/episodes/contains` | Query: `ids` (CSV max 50) | `user-library-read` | `boolean[]` |
| `GET` | `/me/audiobooks` | Query: `limit` (1–50), `offset` | `user-library-read` | `PagingObject<SimplifiedAudiobook>` |
| `PUT` / `DELETE` / `GET /contains` | `/me/audiobooks` | Query: `ids` (CSV max 50) | `user-library-modify` / `read` | `200 OK` / `boolean[]` |
| `GET` | `/me/following` | Query: `type="artist"` (**required**), `after` (artist ID cursor), `limit` (1–50, def 20) | `user-follow-read` | `{ artists: CursorPagingObject<ArtistObject> }` |
| `PUT` | `/me/following` | Query: `type` (`"artist"` \| `"user"`), `ids` (CSV max 50)<br>Body: `{ "ids": [...] }` | `user-follow-modify` | `204 No Content` |
| `DELETE` | `/me/following` | Query: `type` (`"artist"` \| `"user"`), `ids` (CSV max 50)<br>Body: `{ "ids": [...] }` | `user-follow-modify` | `204 No Content` |
| `GET` | `/me/following/contains` | Query: `type` (`"artist"` \| `"user"`), `ids` (CSV max 50) | `user-follow-read` | `boolean[]` |

### 3.6 Playlists (CRUD, Items, Collaborative, Followers, Covers)

| Method | Path | Params / Body | Scope | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/me/playlists` | Query: `limit` (1–50, def 20), `offset` (0–100000) | `playlist-read-private`, `playlist-read-collaborative` | `PagingObject<SimplifiedPlaylist>` |
| `GET` | `/users/{user_id}/playlists` | Path: `user_id`<br>Query: `limit` (1–50), `offset` | `playlist-read-private`, `playlist-read-collaborative` | `PagingObject<SimplifiedPlaylist>` |
| `POST` | `/users/{user_id}/playlists` | Path: `user_id`<br>Body: `{ "name": string, "public"?: bool, "collaborative"?: bool, "description"?: string }` *(Collaborative playlists must have `public: false`)* | `playlist-modify-public`, `playlist-modify-private` | `201 Created`: `PlaylistObject` |
| `GET` | `/playlists/{playlist_id}` | Path: `playlist_id`<br>Query: `market`, `fields` (projection filter), `additional_types` | None (or private/collab scopes) | `200 OK`: `PlaylistObject` |
| `PUT` | `/playlists/{playlist_id}` | Body: `{ "name"?: string, "public"?: bool, "collaborative"?: bool, "description"?: string }` | `playlist-modify-public`, `playlist-modify-private` | `200 OK` |
| `GET` | `/playlists/{playlist_id}/tracks` | Query: `market`, `fields`, `limit` (1–50, def 20 or 100 depending on API revision), `offset`, `additional_types` | Optional private/collab | `PagingObject<PlaylistTrackObject>` |
| `POST` | `/playlists/{playlist_id}/tracks` | Body: `{ "uris": string[] (max 100), "position"?: int }` *(or query `uris`, `position`)* | `playlist-modify-public`, `playlist-modify-private` | `201 Created`: `{ "snapshot_id": string }` |
| `PUT` | `/playlists/{playlist_id}/tracks` | Reorder or Replace:<br>Body: `{ "range_start": int, "insert_before": int, "range_length"?: int (def 1), "snapshot_id"?: string }` OR `{ "uris": string[] }` | `playlist-modify-public`, `playlist-modify-private` | `200 OK`: `{ "snapshot_id": string }` |
| `DELETE` | `/playlists/{playlist_id}/tracks` | Body: `{ "tracks": [{ "uri": string }], "snapshot_id"?: string }` (max 100 tracks) | `playlist-modify-public`, `playlist-modify-private` | `200 OK`: `{ "snapshot_id": string }` |
| `GET` | `/playlists/{playlist_id}/images` | Path: `playlist_id` | None | `ImageObject[]` |
| `PUT` | `/playlists/{playlist_id}/images` | Body: Base64-encoded JPEG image payload (max 256 KB, `Content-Type: image/jpeg`) | `ugc-image-upload`, `playlist-modify-public`/`private` | `202 Accepted` |
| `PUT` | `/playlists/{playlist_id}/followers` | Body (optional): `{ "public"?: boolean }` | `playlist-modify-public`, `playlist-modify-private` | `200 OK` |
| `DELETE` | `/playlists/{playlist_id}/followers` | Path: `playlist_id` | `playlist-modify-public`, `playlist-modify-private` | `200 OK` |
| `GET` | `/playlists/{playlist_id}/followers/contains` | Query: `ids` (CSV up to 5 user IDs) | None | `boolean[]` |

### 3.7 User Profile & Personalization

| Method | Path | Params / Query | Scope | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/me` | — | `user-read-private` (for `product`, `country`, `explicit_content`), `user-read-email` (for `email`) | `PrivateUserObject` |
| `GET` | `/users/{user_id}` | Path: `user_id` | None | `PublicUserObject` |
| `GET` | `/me/top/{type}` | Path: `type` (`"artists"` \| `"tracks"`)<br>Query: `time_range` (`"long_term"` ~1yr \| `"medium_term"` ~6mo [def] \| `"short_term"` ~4wk), `limit` (1–50, def 20), `offset` (def 0) | `user-top-read` | `PagingObject<ArtistObject \| TrackObject>` |

### 3.8 Catalog Resources (Tracks, Albums, Artists, Shows, Episodes, Audiobooks)

| Resource | Endpoints |
| :--- | :--- |
| **Tracks** | `GET /tracks/{id}` (`market`), `GET /tracks` (`ids` max 50, `market`), `GET /audio-features/{id}`*, `GET /audio-features` (`ids` max 100)*, `GET /audio-analysis/{id}`* |
| **Albums** | `GET /albums/{id}` (`market`), `GET /albums` (`ids` max 20, `market`), `GET /albums/{id}/tracks` (`market`, `limit` 1–50, `offset`) |
| **Artists** | `GET /artists/{id}`, `GET /artists` (`ids` max 50), `GET /artists/{id}/albums` (`include_groups`: `album,single,appears_on,compilation`, `market`, `limit` 1–50, `offset`), `GET /artists/{id}/top-tracks` (`market`), `GET /artists/{id}/related-artists`* |
| **Shows** | `GET /shows/{id}` (`market`), `GET /shows` (`ids` max 50, `market`), `GET /shows/{id}/episodes` (`market`, `limit` 1–50, `offset`) |
| **Episodes** | `GET /episodes/{id}` (`market`), `GET /episodes` (`ids` max 50, `market`) |
| **Audiobooks & Chapters** | `GET /audiobooks/{id}` (`market`), `GET /audiobooks` (`ids` max 50, `market`), `GET /audiobooks/{id}/chapters` (`market`, `limit` 1–50, `offset`), `GET /chapters/{id}` (`market`), `GET /chapters` (`ids` max 50, `market`) |
| **Recommendations** | `GET /recommendations` (`seed_artists`, `seed_tracks`, `seed_genres` [1–5 seeds combined], `limit` 1–100 [def 20], `market`, plus `min_*` / `max_*` / `target_*` for `acousticness`, `danceability`, `duration_ms`, `energy`, `instrumentalness`, `key`, `liveness`, `loudness`, `mode`, `popularity`, `speechiness`, `tempo`, `time_signature`, `valence`)*, `GET /recommendations/available-genre-seeds`* |

> *\*Deprecation Note (2024–2026 Policy):* Spotify deprecated `/recommendations`, `/recommendations/available-genre-seeds`, `/audio-features`, `/audio-analysis`, `/artists/{id}/related-artists`, and editorial `/browse/featured-playlists` for newly registered third-party applications in Development Mode. Legacy allowlisted apps and first-party Pathfinder equivalents continue operating.

---

## 4. Live-Observed First-Party Endpoints (`open.spotify.com`)

Captured directly during live browser navigation across `/`, `/search`, `/search/daft%20punk`, and `/playlist/37i9dQZF1DXcBWIGoYBM5M`.

### 4.1 Pathfinder GraphQL Gateway (`POST https://api-partner.spotify.com/pathfinder/v2/query`)

Spotify's Web Player does **not** call `api.spotify.com/v1` for catalog browsing, home feeds, search, or playlist views. Instead, it sends **Persisted GraphQL Queries** to Pathfinder v2.

#### Required Request Headers (Observed)
```http
POST /pathfinder/v2/query HTTP/2
Host: api-partner.spotify.com
authorization: Bearer <access_token>
client-token: <client_token_from_clienttoken_svc>
app-platform: WebPlayer
spotify-app-version: 1.3.13.564.gcfc0aedb4347
accept: application/json
accept-language: en
content-type: application/json;charset=UTF-8
origin: https://open.spotify.com
referer: https://open.spotify.com/
```

#### Request Body Contract (Persisted Query Envelope)
```json
{
  "operationName": "<OperationName>",
  "variables": { "...": "..." },
  "extensions": {
    "persistedQuery": {
      "version": 1,
      "sha256Hash": "<64-char-hex-hash>"
    }
  }
}
```

#### Live-Observed Pathfinder Operations

| `operationName` | Observed `sha256Hash` | Variables | Observed Response Root (`data.*`) |
| :--- | :--- | :--- | :--- |
| `home` | `5fb7da7a03ee2776c0670856609cb85a189a3cecc36cc160b91cde79063b9cf1` | `includeHomeChapterVideoCards`, `homeEndUserIntegration: "INTEGRATION_WEB_PLAYER"`, `timeZone`, `sp_t`, `facet`, `sectionItemsLimit: 10`, `includeEpisodeContentRatingsV2` | `home` (`HomeResponsePayload`: `greeting`, `sectionContainer`, `homeChips`) + `extensions.responseIds["/home"].continuum` |
| `browseAll` | `dbd8b55e09a58afc52eab438bc228ba28fd72ac2f2148c6c26354980e4579001` | `pagePagination: {offset, limit}`, `sectionPagination: {offset, limit}`, `browseEndUserIntegration: "INTEGRATION_WEB_PLAYER"` | `browseStart` (`BrowseSectionContainer`: `sections.items`, `uri: "spotify:page:0JQ5DArNBzkmxXHCBROWSE"`) |
| `recentSearches` | `ece96d7b82c820fb9938dd1df50dee3e53737d808c3883e3d01c467c423601b0` | `limit: 50`, `includeAuthors`, `includeEpisodeContentRatingsV2` | `recentSearches` (`GenericError` when unauthenticated) |
| `searchDesktop` | `eef7cc54888d91bdd6802623477873caa3948ae173a0c34fd86827b267e94c03` | `searchTerm`, `offset`, `limit: 10`, `numberOfTopResults: 5`, `includeAudiobooks`, `includePreReleases`, `sectionFilters: ["GENERIC"]` | `searchV2`: `topResultsV2` (`featured`, `itemsV2`), `tracksV2`, `albumsV2`, `artists`, `playlists`, `podcasts`, `episodes`, `audiobooks`, `genres`, `users`, `chipOrder` |
| `fetchPlaylist` | `21ea11a6ac75a5f3e01fd365d29c18e0a4a8b7dc09f89bbb5d73910190c6acaf` | `uri`, `offset: 0`, `limit: 25`, `enableWatchFeedEntrypoint`, `includeEpisodeContentRatingsV2` | `playlistV2` (`Playlist`: `name`, `description`, `followers`, `following`, `format`, `images`, `ownerV2`, `revisionId`, `sharingInfo`, `visualIdentity`, `content: PlaylistItemsPage`, `currentUserCapabilities`) |
| `fetchPlaylistMetadata` | `21ea11a6ac75a5f3e01fd365d29c18e0a4a8b7dc09f89bbb5d73910190c6acaf` | `uri`, `offset: 0`, `limit: 100`, `enableWatchFeedEntrypoint` | `playlistV2` (or `NotFound` union variant `{ __typename: "NotFound", message }`) |
| `fetchPlaylistContents` | `21ea11a6ac75a5f3e01fd365d29c18e0a4a8b7dc09f89bbb5d73910190c6acaf` | `uri`, `offset: 25`, `limit: 50`, `includeEpisodeContentRatingsV2` | `playlistV2.content` (`PlaylistItemsPage`: `items`, `pagingInfo: { limit, offset }`, `totalCount`) |
| `playlistPermissions` | `e43d1d35f231cf289c23c9d9c489f4a4f502e4eda09839c530608f107b6556b8` | `uri` | `playlistV2` (`basePermission`, `currentUserCapabilities`, `members.items`) |
| `fetchExtractedColors` | `36e90fcaea00d47c695fce31874efeb2519b97d4cd0ee1abfb4f8dc9348596ea` | `imageUris: string[]` | `extractedColors[]` (`colorDark`, `colorLight`, `colorRaw`, each `{ hex, isFallback }`) |

### 4.2 SPClient & Auxiliary Internal Endpoints (Observed + Documented)

| Method | Host & Path | Purpose | Evidence Tier |
| :--- | :--- | :--- | :--- |
| `POST` | `https://gae2-spclient.spotify.com/remote-config-resolver/v3/unauth/configuration` | Fetches feature flags / RCS policy properties (`configuration.assignedValues[]`, `ETag` cached) | **Observed Live** |
| `GET` | `https://spclient.wg.spotify.com/widevine-license/v1/application-certificate` | Fetches binary Widevine EME service certificate (`application/octet-stream`, `max-age=86400`) | **Observed Live** |
| `GET` | `https://spclient.wg.spotify.com/library-import/v1/eligible` | Checks library import eligibility for session | **Observed Live** |
| `POST` | `https://gae2-spclient.spotify.com/gabo-receiver-service/public/v3/events` | Unauthenticated UBI telemetry events (`UbiProd1ImpressionNonAuth`, `EventSenderStats2NonAuth`) | **Observed Live** |
| `POST` | `https://gae2-spclient.spotify.com/gabo-receiver-service/v3/events` | Authenticated/session performance & semantic telemetry (`SemanticMetricClient`: `time-to-page-load-nanoseconds`) | **Observed Live** |
| `GET` | `https://www.spotify.com/api/masthead/v1/masthead?market=in&language=en...` | Global navigation masthead links/localization | **Observed Live** |
| `GET` | `https://spclient.wg.spotify.com/color-lyrics/v2/track/{track_id}` | Synchronized line/syllable lyrics + background colors (`app-platform: WebPlayer`) | **Reverse-Engineered** |
| `PUT`/`POST` | `https://gae2-spclient.spotify.com/connect-state/v1/...` | Spotify Connect device registration & state mutation | **Reverse-Engineered** |

---

## 5. Request / Response Patterns, Pagination, Rate Limiting & Errors

### 5.1 Standard Request & Response Headers

**Public Web API (`api.spotify.com/v1`):**
- Request:
  - `Authorization: Bearer <access_token>` (required on all endpoints)
  - `Content-Type: application/json` (for JSON bodies; `image/jpeg` for cover upload; `application/x-www-form-urlencoded` for `/api/token`)
- Response:
  - `Content-Type: application/json; charset=utf-8`
  - `Cache-Control` / `ETag` (supports `If-None-Match` -> `304 Not Modified`)
  - `Retry-After` (present on `429 Too Many Requests`, integer seconds)

**First-Party Web Player (`open.spotify.com` -> `api-partner` / `spclient`, Live-Observed):**
- Infrastructure runs behind **Envoy** edge proxy (`server: envoy`, HTTP/2 & HTTP/3 `alt-svc: h3=":443"`), using `zstd` and `gzip` response compression (`content-encoding: zstd`).
- Request headers include `authorization: Bearer ...`, `client-token: ...`, `app-platform: WebPlayer`, `spotify-app-version: 1.3.13.564.gcfc0aedb4347`, `accept-language`, and Sentry distributed tracing (`sentry-trace`, `baggage`) on `/api/token` and `/api/server-time`.

### 5.2 Pagination Patterns

Spotify uses **two distinct pagination mechanisms**:

#### A. Offset-Based Pagination (`PagingObject`)
Used by `/search`, `/me/tracks`, `/me/albums`, `/me/playlists`, `/playlists/{id}/tracks`, `/artists/{id}/albums`, `/me/top/{type}`, and Pathfinder `fetchPlaylistContents`.
- **Query Params:** `limit` (typically `1`–`50`, default `20`; playlist adds up to `100`), `offset` (0-based index, default `0`).
- **Response Envelope:**
```json
{
  "href": "https://api.spotify.com/v1/me/tracks?offset=0&limit=20",
  "limit": 20,
  "next": "https://api.spotify.com/v1/me/tracks?offset=20&limit=20",
  "offset": 0,
  "previous": null,
  "total": 412,
  "items": [ ... ]
}
```
*(In Pathfinder GraphQL, `PagingObject` is replaced by `{ items: [...], pagingInfo: { limit, offset }, totalCount }`.)*

#### B. Cursor-Based Pagination (`CursorPagingObject`)
Used for real-time/append-only or large sorted sets:
1. **`GET /v1/me/player/recently-played`** — Uses Unix millisecond timestamp cursors:
   - Query: `after=<unix_ms>` OR `before=<unix_ms>` (**mutually exclusive**), `limit` (1–50). Rolling cap of 50 most recent plays.
2. **`GET /v1/me/following?type=artist`** — Uses entity ID cursors:
   - Query: `after=<last_artist_id>`, `limit` (1–50).
- **Cursor Response Envelope:**
```json
{
  "href": "https://api.spotify.com/v1/me/player/recently-played?limit=20",
  "limit": 20,
  "next": "https://api.spotify.com/v1/me/player/recently-played?before=1732856120000&limit=20",
  "cursors": {
    "after": "1732859990000",
    "before": "1732856120000"
  },
  "total": 50,
  "items": [ ... ]
}
```

### 5.3 Rate Limiting

- **Algorithm:** Calculated over a **rolling 30-second window** based on total requests sent by the Client ID (shared developer bucket in Development Mode; higher per-app/per-user allocation in Extended Quota Mode).
- **Trigger:** Returns HTTP `429 Too Many Requests` with a `Retry-After: <seconds>` header.
- **Two Distinct `429` Cases:**
  1. **Burst / Rolling Window Rate Limit:** Transient; honor `Retry-After` + exponential backoff with jitter.
  2. **Development Mode Quota Exhausted:**
     ```json
     {
       "error": {
         "status": 429,
         "message": "Too many requests",
         "reason": "QUOTA_EXCEEDED"
       }
     }
     ```
- **Mitigation Patterns:** Use batch endpoints (`GET /tracks?ids=...`, `GET /albums?ids=...`, `GET /artists?ids=...`), honor `ETag`/`If-None-Match` (`304 Not Modified`), and debounce search inputs.

### 5.4 HTTP Status Codes & Error Response Shapes

#### Standard Web API Error Envelope
```json
{
  "error": {
    "status": 401,
    "message": "The access token expired"
  }
}
```
*(Some player/quota errors include an optional `"reason"` string such as `"NO_ACTIVE_DEVICE"`, `"PREMIUM_REQUIRED"`, or `"QUOTA_EXCEEDED"`.)*

| HTTP Status | Meaning | Typical Cause & Client Action |
| :--- | :--- | :--- |
| `200 OK` | Success | Parse JSON body. |
| `201 Created` | Resource created | Playlist created / tracks added (`snapshot_id` returned). |
| `202 Accepted` | Async accepted | Custom playlist cover image queued for processing. |
| `204 No Content` | Success, empty body | Playback controls (`play`, `pause`, `next`, `seek`), unfollow, or inactive player (`GET /me/player`). |
| `304 Not Modified` | Cache hit | `If-None-Match` ETag matched; reuse cached response. |
| `400 Bad Request` | Invalid syntax/params | Invalid ID, conflicting `before`/`after`, or `context_uri` + `uris` both supplied. |
| `401 Unauthorized` | Invalid/expired token | Trigger `refresh_token` grant; if refresh fails, re-run PKCE `/authorize`. |
| `403 Forbidden` | Permission denied | Missing OAuth scope, Free tier calling Premium-only `/me/player/*`, or restricted/deprecated endpoint. |
| `404 Not Found` | Resource missing | Invalid track/playlist ID, or no active playback device (`reason: "NO_ACTIVE_DEVICE"`). |
| `429 Too Many Requests` | Rate limit / quota hit | Pause all requests for `Retry-After` seconds; apply exponential backoff. |
| `500` / `502` / `503` | Upstream failure | Transient Spotify backend/Envoy error; retry with exponential backoff. |

*Note on GraphQL (Pathfinder):* Pathfinder returns HTTP `200 OK` even for missing entities or auth failures, encoding errors inside the JSON payload via GraphQL union types (observed live: `data.playlistV2.__typename: "NotFound"` and `data.recentSearches.__typename: "GenericError"`).

---

## 6. Real-Time Communication & Playback Sync (WebSocket / Dealer)

*(Note: During our unauthenticated live crawl, `open.spotify.com` resolved `dealer-g2` via `apresolve.spotify.com` but did not open the WebSocket because Dealer requires an authenticated user session; the protocol mechanics below reflect documented Spotify Connect / Web Playback SDK and reverse-engineered Dealer behavior.)*

### 6.1 Dealer WebSocket Connection Lifecycle

1. **Endpoint Resolution (Live-Observed):**
   - `GET https://apresolve.spotify.com/?type=dealer-g2&type=spclient` returns regional Dealer hosts such as `gae2-dealer.g2.spotify.com:443` (legacy fallback: `dealer.spotify.com`).
2. **WebSocket Handshake:**
   - Connect via:
     ```text
     wss://gae2-dealer.g2.spotify.com/?access_token=<USER_ACCESS_TOKEN>
     ```
   - Dealer assigns a unique session identifier returned in the initial WebSocket message headers as **`Spotify-Connection-Id`** (`hm://pusher/v1/connections/<connection_id>`).
3. **Subscribing to Real-Time State Streams:**
   - Dealer is a generic push multiplexer. To receive Spotify Connect playback events, the client binds its `Spotify-Connection-Id`:
     ```http
     PUT https://api.spotify.com/v1/me/notifications/player?connection_id=<SPOTIFY_CONNECTION_ID>
     Authorization: Bearer <USER_ACCESS_TOKEN>
     ```
   - *(Internal `connect-state` clients additionally register a device via `PUT https://gae2-spclient.spotify.com/connect-state/v1/devices/<device_id>` with `X-Spotify-Connection-Id`.)*
4. **Heartbeat Keep-Alive:**
   - Client sends a JSON frame every **15–30 seconds**:
     ```json
     { "type": "ping" }
     ```
   - Server responds with `{ "type": "pong" }`.

### 6.2 Inbound Dealer Message Types & Drift-Free Sync

Dealer frames carry a `type` (`"message"` or `"request"`), a `uri` identifying the internal subsystem, `headers`, and `payloads[]`:
- **`hm://connect-state/v1/connect/volume`** — Remote volume change events.
- **`hm://connect-state/v1/cluster`** — Full `Cluster` snapshot (`active_device_id`, `player_state`: `track`, `index`, `position_as_of_timestamp`, `timestamp`, `is_playing`, `is_paused`, `options`, `context_uri`, `devices` map).
- **`hm://playlist/v2/playlist/<id>`** — Live collaborative playlist mutation notifications (triggers client refetch of `fetchPlaylist`).

**Local Playback Clock Interpolation:**
To render a smooth 60fps progress bar without polling the server every second, the client stores the snapshot `(progress_ms, timestamp, is_playing)` and computes live position locally:
```javascript
const currentPositionMs = isPlaying
  ? Math.min(durationMs, progressMs + (Date.now() - serverSyncedTimestamp))
  : progressMs;
```

### 6.3 Official Browser Playback Bridge (`Spotify Web Playback SDK`)

For third-party web apps using the official SDK (`https://sdk.scdn.co/spotify-player.js`), Spotify encapsulates Dealer + Widevine EME + Encrypted Media Extensions behind `Spotify.Player`:
- **Lifecycle Events:** `ready` (`{ device_id }`), `not_ready` (`{ device_id }`), `player_state_changed` (`WebPlaybackState`), `initialization_error`, `authentication_error`, `account_error` (fires if non-Premium), `playback_error`.
- **`player_state_changed` State Shape:**
  - `paused` (`boolean`), `position` (`number` ms), `duration` (`number` ms), `shuffle` (`boolean`), `repeat_mode` (`0 | 1 | 2`)
  - `context`: `{ uri, metadata }`
  - `track_window`: `{ current_track, previous_tracks[], next_tracks[] }`
  - `disallows`: `{ pausing, peeking_next, peeking_prev, seeking, skipping_next, skipping_prev }`

---

## 7. Core Data Models (Public Web API Schemas)

### 7.1 `ImageObject`
| Field | Type | Nullable | Description |
| :--- | :--- | :--- | :--- |
| `url` | `string` | No | Source CDN URL (`https://i.scdn.co/image/...`). |
| `height` | `integer` | Yes | Image height in pixels (may be `null` for user-uploaded images). |
| `width` | `integer` | Yes | Image width in pixels. |

### 7.2 `ArtistObject` (Full) & `SimplifiedArtistObject`
*Simplified omits `followers`, `genres`, `images`, and `popularity`.*

| Field | Type | Description |
| :--- | :--- | :--- |
| `external_urls` | `{ spotify: string }` | Canonical `open.spotify.com/artist/{id}` URL. |
| `followers` | `{ href: null, total: integer }` | Follower count (`Full` only). |
| `genres` | `string[]` | Associated genres (`Full` only). |
| `href` | `string` | Web API endpoint URL for full artist object. |
| `id` | `string` | Base62 Spotify Artist ID. |
| `images` | `ImageObject[]` | Artist imagery, widest first (`Full` only). |
| `name` | `string` | Artist name. |
| `popularity` | `integer` | `0`–`100` score (`Full` only). |
| `type` | `string` | `"artist"` |
| `uri` | `string` | `"spotify:artist:{id}"` |

### 7.3 `AlbumObject` (Full) & `SimplifiedAlbumObject`
*Simplified omits `copyrights`, `external_ids`, `genres`, `label`, `popularity`, and `tracks`.*

| Field | Type | Description |
| :--- | :--- | :--- |
| `album_type` | `string` | `"album"` \| `"single"` \| `"compilation"` |
| `total_tracks` | `integer` | Total tracks on the album. |
| `available_markets` | `string[]` | ISO 3166-1 alpha-2 country codes. |
| `external_urls` | `{ spotify: string }` | Public Spotify URL. |
| `href` | `string` | Web API URL. |
| `id` | `string` | Spotify Album ID. |
| `images` | `ImageObject[]` | Cover art (typically 640x640, 300x300, 64x64). |
| `name` | `string` | Album title. |
| `release_date` | `string` | e.g., `"1981-12-15"` or `"1981"`. |
| `release_date_precision` | `string` | `"year"` \| `"month"` \| `"day"` |
| `restrictions` | `{ reason: "market" \| "product" \| "explicit" }` | Optional content restriction object. |
| `type` | `string` | `"album"` |
| `uri` | `string` | `"spotify:album:{id}"` |
| `artists` | `SimplifiedArtistObject[]` | Album artists. |
| `tracks` | `PagingObject<SimplifiedTrackObject>` | Paginated album tracks (`Full` only). |
| `copyrights` | `Array<{ text: string, type: "C" \| "P" }>` | Copyright / phonogram statements (`Full` only). |
| `external_ids` | `{ isrc?: string, ean?: string, upc?: string }` | Industry IDs (`Full` only). |
| `genres` | `string[]` | Album genres (`Full` only; often empty). |
| `label` | `string` | Record label (`Full` only). |
| `popularity` | `integer` | `0`–`100` (`Full` only). |

### 7.4 `TrackObject` (Full) & `SimplifiedTrackObject`
*Simplified omits `album`, `external_ids`, and `popularity`.*

| Field | Type | Description |
| :--- | :--- | :--- |
| `album` | `SimplifiedAlbumObject` | Parent album (`Full` only). |
| `artists` | `SimplifiedArtistObject[]` | Performing artists. |
| `available_markets` | `string[]` | ISO country codes (omitted if `market` param passed). |
| `disc_number` | `integer` | Disc index (starts at `1`). |
| `duration_ms` | `integer` | Track length in milliseconds. |
| `explicit` | `boolean` | `true` if explicit lyrics. |
| `external_ids` | `{ isrc?: string, ean?: string, upc?: string }` | External IDs (`Full` only). |
| `external_urls` | `{ spotify: string }` | Canonical web URL. |
| `href` | `string` | Web API URL. |
| `id` | `string` | Spotify Track ID (`null` if local file). |
| `is_playable` | `boolean` | Present when track relinking (`market`) is active. |
| `linked_from` | `LinkedTrackObject` (`{ external_urls, href, id, type, uri }`) | Original track before market relinking. |
| `restrictions` | `{ reason: "market" \| "product" \| "explicit" }` | Playability restriction. |
| `name` | `string` | Track title. |
| `popularity` | `integer` | `0`–`100` (`Full` only). |
| `preview_url` | `string \| null` | *Deprecated* 30s MP3 preview URL. |
| `track_number` | `integer` | Position on disc. |
| `type` | `string` | `"track"` |
| `uri` | `string` | `"spotify:track:{id}"` |
| `is_local` | `boolean` | `true` for user-imported local files. |

### 7.5 `PlaylistObject` & `PlaylistTrackObject`
| Field | Type | Description |
| :--- | :--- | :--- |
| `collaborative` | `boolean` | `true` if other users can modify items. |
| `description` | `string \| null` | HTML-escaped playlist description. |
| `external_urls` | `{ spotify: string }` | Public playlist URL. |
| `followers` | `{ href: null, total: integer }` | Follower count (`Full` `PlaylistObject` only). |
| `href` | `string` | Web API URL. |
| `id` | `string` | Spotify Playlist ID. |
| `images` | `ImageObject[]` | Cover artwork (empty, 1 custom image, or up to 3 mosaic/sizes). |
| `name` | `string` | Playlist title. |
| `owner` | `PublicUserObject` | Playlist creator (`id`, `display_name`, `uri`, `href`, `external_urls`, `type`). |
| `public` | `boolean \| null` | `true` = public, `false` = private, `null` = irrelevant. |
| `snapshot_id` | `string` | Version token for optimistic concurrency control on mutations. |
| `tracks` | `PagingObject<PlaylistTrackObject>` | In `SimplifiedPlaylist`, contains `{ href, total }` without `items`. |
| `type` | `string` | `"playlist"` |
| `uri` | `string` | `"spotify:playlist:{id}"` |

**`PlaylistTrackObject`:**
```json
{
  "added_at": "2026-11-29T05:25:58Z",
  "added_by": {
    "external_urls": { "spotify": "https://open.spotify.com/user/..." },
    "href": "https://api.spotify.com/v1/users/...",
    "id": "spotify",
    "type": "user",
    "uri": "spotify:user:spotify"
  },
  "is_local": false,
  "track": { "...": "TrackObject | EpisodeObject" }
}
```

### 7.6 `PrivateUserObject` & `PublicUserObject`
| Field | Type | Scope / Object | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `string` | Public & Private | Spotify user ID. |
| `display_name` | `string \| null` | Public & Private | Profile display name. |
| `external_urls` | `{ spotify: string }` | Public & Private | Profile URL. |
| `href` | `string` | Public & Private | Web API URL. |
| `images` | `ImageObject[]` | Public & Private | Avatar images. |
| `type` | `string` | Public & Private | `"user"` |
| `uri` | `string` | Public & Private | `"spotify:user:{id}"` |
| `email` | `string` | Private (`/me`, `user-read-email`) | Unverified user email. |
| `country` | `string` | Private (`/me`, `user-read-private`) | ISO 3166-1 alpha-2 *(marked deprecated in newer API docs)*. |
| `product` | `string` | Private (`/me`, `user-read-private`) | `"premium"` \| `"free"` \| `"open"` *(marked deprecated)*. |
| `explicit_content` | `{ filter_enabled: bool, filter_locked: bool }` | Private (`/me`, `user-read-private`) | Explicit playback settings *(marked deprecated)*. |
| `followers` | `{ href: null, total: integer }` | Public & Private | Follower count *(marked deprecated on User objects)*. |

### 7.7 `ShowObject` & `EpisodeObject`
**`ShowObject` (Full):**
- Core fields: `id`, `name`, `description`, `html_description`, `publisher`, `media_type` (`"audio"`), `explicit` (`boolean`), `is_externally_hosted` (`boolean`), `languages` (`string[]`), `available_markets` (`string[]`), `copyrights` (`Array<{ text, type }>`), `images` (`ImageObject[]`), `total_episodes` (`integer`), `external_urls`, `href`, `type: "show"`, `uri`.
- Nested: `episodes` (`PagingObject<SimplifiedEpisodeObject>` — omitted in `SimplifiedShowObject`).

**`EpisodeObject` (Full):**
- Core fields: `id`, `name`, `description`, `html_description`, `duration_ms` (`integer`), `audio_preview_url` (`string | null`), `explicit` (`boolean`), `is_externally_hosted` (`boolean`), `is_playable` (`boolean`), `language` (`string`, deprecated in favor of `languages`), `languages` (`string[]`), `release_date` (`string`), `release_date_precision` (`"year" | "month" | "day"`), `resume_point` (`{ fully_played: boolean, resume_position_ms: integer }`, requires `user-read-playback-position`), `restrictions` (`{ reason }`), `images` (`ImageObject[]`), `external_urls`, `href`, `type: "episode"`, `uri`.
- Nested: `show` (`SimplifiedShowObject` — omitted in `SimplifiedEpisodeObject`).

---

## 8. Frontend State Management Architecture

### 8.1 Live-Observed Runtime Evidence (`open.spotify.com`)

Inspecting the live DOM and JavaScript environment of `https://open.spotify.com/` revealed the following concrete architectural signals:
1. **React + React Router Shell:**
   - `#main` mounts a React Fiber root (`__reactContainer$...`).
   - `window.__reactRouterVersion` is exposed globally, confirming **React Router** for client-side SPA navigation.
2. **Server-Injected Bootstrap Configuration (`<script>` JSON islands):**
   - `script#appServerConfig` — Environment, locale, market, and API host settings.
   - `script#__CDN_FILE_URLS__` — Hashed Webpack chunk manifest (`open.spotifycdn.com/cdn/build/web-player/vendor~web-player.*.js` and `web-player.*.js`).
   - `script#featureFlags`, `script#remoteConfig`, `script#seoExperiments` — Initial synchronous experiment/config hydration prior to async `remote-config-resolver/v3/unauth/configuration` reconciliation.
3. **GraphQL Normalized Cache + Persisted Queries:**
   - Every view (`/`, `/search`, `/playlist/{id}`) triggers parallel `POST /pathfinder/v2/query` persisted GraphQL calls (`fetchPlaylist` + `playlistPermissions` + `fetchExtractedColors`) keyed by `spotify:<type>:<id>` URIs and `offset`/`limit` pages.

### 8.2 State Topology & Patterns (Inferred Architecture for Reconstruction)

To replicate Spotify's web client cleanly without audio glitches, re-render storms, or stale cross-view entity state, state is partitioned into **four layers**:

#### Layer 1: Singleton Audio & Connect Controller (Outside React)
Audio elements, MediaSource Extensions (MSE) buffers, Widevine EME CDM sessions, and the Dealer WebSocket live **outside** React component trees in a singleton service (`PlayerEngine` / `Spotify.Player`). It emits throttled state snapshots into the store so route transitions never interrupt audio playback.

#### Layer 2: Global Client & Playback Store (Redux Toolkit or Zustand)
```text
Store Root
├── auth
│   ├── accessToken, clientToken, expiresAt
│   ├── refreshPromise (single-flight mutex to prevent concurrent refresh races)
│   └── user: { id, displayName, product, country }
├── player
│   ├── activeDeviceId, devices[]
│   ├── isPlaying, repeatMode ('off' | 'context' | 'track'), shuffle
│   ├── volumePercent, isMuted
│   ├── syncedPositionMs, syncedAtTimestampMs, durationMs
│   └── contextUri, currentTrackUri
├── queue
│   ├── previousUris[], currentUri, nextUris[]
│   └── optimisticMutations[]
└── ui
    ├── leftSidebarWidth, isRightPanelOpen ('queue' | 'lyrics' | 'devices' | null)
    ├── activeModal, contextMenuState
    └── extractedDominantColorHex (updated via fetchExtractedColors)
```

#### Layer 3: Normalized Entity / Server Cache (Apollo / TanStack Query / RTK Normalized Entities)
- **URI-Keyed Normalization:** Entities (`spotify:track:...`, `spotify:album:...`, `spotify:playlist:...`) are normalized by URI/ID rather than duplicated per page. For example, liking a track in a search result immediately updates the heart/checkmark state inside the playlist table and Now Playing bar via shared cache key invalidation or optimistic update.
- **Snapshot-Aware Optimistic Updates:** Playlist mutations capture `snapshot_id`, optimistically update the cached track list, and reconcile on `200`/`201` response (or roll back on error).

#### Layer 4: High-Frequency Performance Safeguards
1. **Progress Timer Isolation:** A local `requestAnimationFrame` or 250ms interval inside the `ProgressBar` / `SeekBar` component interpolates `progressMs + (Date.now() - syncedAtTimestampMs)` using a `ref` or fine-grained selector, preventing the entire App/TrackList from re-rendering every frame.
2. **Memoized Selectors (`reselect` / atomic Zustand selectors):** Track rows subscribe only to `(trackUri === currentTrackUri)` and `isSaved[trackUri]`, remaining completely static during playback ticks.
3. **List Virtualization:** Large playlists (10,000+ tracks) and Liked Songs paginate via `offset`/`limit` chunks (`limit=50` or `100` observed in `fetchPlaylistContents`) paired with windowed DOM virtualization so only visible rows mount.
4. **Single-Flight Token Refresh Interceptor:** An HTTP client wrapper catches `401 Unauthorized`, queues all concurrent in-flight API calls behind one `refreshToken()` promise, replays them with the new Bearer token, and rejects cleanly only if the refresh token itself is revoked.
