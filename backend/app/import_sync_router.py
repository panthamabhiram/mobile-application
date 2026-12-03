import asyncio
import base64
import csv
import hashlib
import html
import io
import ipaddress
import json
import os
import re
import secrets
import time
import urllib.parse
import uuid
from typing import Any, Dict, List, Optional, Tuple

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from app import auth, db
from app.services import music_service

router = APIRouter(prefix="/api/import", tags=["import-sync"])

# Temporary PKCE state cache (15 min expiry)
_OAUTH_STATES: Dict[str, Dict[str, Any]] = {}


def _cleanup_oauth_states() -> None:
    now = int(time.time())
    expired = [k for k, v in _OAUTH_STATES.items() if now - int(v.get("created_at", 0)) > 900]
    for k in expired:
        _OAUTH_STATES.pop(k, None)


def _pkce_pair() -> Tuple[str, str]:
    verifier = secrets.token_urlsafe(48)
    digest = hashlib.sha256(verifier.encode("utf-8")).digest()
    challenge = base64.urlsafe_b64encode(digest).decode("utf-8").rstrip("=")
    return verifier, challenge


def _provider_client_id(provider: str, override: Optional[str] = None) -> str:
    if override and override.strip():
        return override.strip()
    if provider == "spotify":
        return (os.getenv("SPOTIFY_CLIENT_ID") or "").strip()
    if provider in ("youtube_music", "youtube"):
        return (os.getenv("GOOGLE_CLIENT_ID") or os.getenv("YTMUSIC_CLIENT_ID") or "").strip()
    return ""


def _provider_client_secret(provider: str) -> str:
    if provider == "spotify":
        return (os.getenv("SPOTIFY_CLIENT_SECRET") or "").strip()
    if provider in ("youtube_music", "youtube"):
        return (os.getenv("GOOGLE_CLIENT_SECRET") or os.getenv("YTMUSIC_CLIENT_SECRET") or "").strip()
    return ""


# ---------------- Schemas ----------------

class OAuthStartBody(BaseModel):
    provider: str
    redirectUri: str
    clientId: Optional[str] = None


class OAuthExchangeBody(BaseModel):
    state: str
    code: str
    redirectUri: str


class ParseImportBody(BaseModel):
    provider: str = "auto"
    url: Optional[str] = None
    text: Optional[str] = None
    filename: Optional[str] = None


class ImportTrackRaw(BaseModel):
    id: Optional[str] = None
    title: str
    artist: str = "Unknown Artist"
    album: str = ""
    durationMs: int = 180000
    imageUrl: str = ""
    source: str = "external"
    videoId: Optional[str] = None


class ImportCollectionSelected(BaseModel):
    id: str
    kind: str  # 'liked' | 'playlist' | 'album' | 'artist'
    name: str
    imageUrl: str = ""
    tracks: List[ImportTrackRaw]


class CommitImportBody(BaseModel):
    provider: str
    sourceUrl: Optional[str] = None
    addToLikedSongs: bool = True
    savePlaylists: bool = False
    keepSynced: bool = False
    collections: List[ImportCollectionSelected]


class PushExportBody(BaseModel):
    provider: str  # 'spotify' | 'youtube_music'
    playlistName: str = "Verve Liked Songs"
    tracks: List[ImportTrackRaw]


class ExportFileBody(BaseModel):
    format: str = "csv"  # 'csv' | 'json' | 'txt'
    name: str = "Verve Music Export"
    tracks: List[ImportTrackRaw]


class ParallelOutboundTarget(BaseModel):
    provider: str  # 'spotify' | 'youtube_music' | 'csv' | 'json' | 'txt'
    playlistName: str = "Verve Sync Mix"
    tracks: List[ImportTrackRaw] = []


class ParallelTransferBody(BaseModel):
    runSavedSyncs: bool = True
    inbound: Optional[CommitImportBody] = None
    inboundUrl: Optional[str] = None
    outboundTargets: List[ParallelOutboundTarget] = []


# ---------------- Provider Status & Real OAuth ----------------

@router.get("/providers")
def get_import_providers(request: Request) -> Dict[str, Any]:
    uid = auth.get_current_user_id(request)
    connected = {c["provider"]: c for c in db.list_oauth_connections(uid)}
    spotify_cid = _provider_client_id("spotify")
    google_cid = _provider_client_id("youtube_music")
    return {
        "providers": [
            {
                "id": "spotify",
                "name": "Spotify",
                "oauthSupported": True,
                "oauthConfigured": bool(spotify_cid),
                "requiresClientIdOnly": True,
                "supportsPublicUrl": True,
                "supportsPush": True,
                "connected": connected.get("spotify"),
                "note": "Sign in with Spotify OAuth for Liked Songs, playlists, albums & artists—or paste any public Spotify link.",
            },
            {
                "id": "youtube_music",
                "name": "YouTube Music",
                "oauthSupported": True,
                "oauthConfigured": bool(google_cid),
                "requiresClientIdOnly": False,
                "supportsPublicUrl": True,
                "supportsPush": True,
                "connected": connected.get("youtube_music"),
                "note": "Connect Google OAuth for personal YouTube playlists—or paste any YouTube Music playlist URL directly.",
            },
            {
                "id": "jiosaavn",
                "name": "JioSaavn",
                "oauthSupported": False,
                "oauthConfigured": False,
                "supportsPublicUrl": True,
                "supportsPush": False,
                "connected": None,
                "note": "JioSaavn offers no public third-party OAuth API. Import directly via playlist/album URL or pasted track list.",
            },
            {
                "id": "youtube",
                "name": "YouTube",
                "oauthSupported": False,
                "oauthConfigured": False,
                "supportsPublicUrl": True,
                "supportsPush": False,
                "connected": None,
                "note": "Paste any public YouTube playlist link directly without sign-in.",
            },
            {
                "id": "amazon_music",
                "name": "Amazon Music",
                "oauthSupported": False,
                "oauthConfigured": False,
                "supportsPublicUrl": False,
                "supportsPush": False,
                "connected": None,
                "note": "Amazon Music API is partner-restricted. Export CSV/text via TuneMyMusic/Soundiiz or paste your track list here.",
            },
            {
                "id": "apple_music",
                "name": "Apple Music",
                "oauthSupported": False,
                "oauthConfigured": False,
                "supportsPublicUrl": False,
                "supportsPush": False,
                "connected": None,
                "note": "Requires Apple MusicKit team credentials. Paste track list or upload an exported CSV/XML/TXT library file.",
            },
        ]
    }


@router.post("/oauth/authorize-url")
def start_oauth(body: OAuthStartBody, request: Request) -> Dict[str, Any]:
    uid = auth.get_current_user_id(request)
    provider = body.provider.strip().lower()
    if provider not in ("spotify", "youtube_music"):
        raise HTTPException(status_code=400, detail="OAuth direct login is supported for Spotify and YouTube Music only")

    client_id = _provider_client_id(provider, body.clientId)
    if not client_id:
        env_key = "SPOTIFY_CLIENT_ID" if provider == "spotify" else "GOOGLE_CLIENT_ID"
        raise HTTPException(
            status_code=400,
            detail=f"Missing {env_key}. Enter your App Client ID below or configure it in backend .env.",
        )

    _cleanup_oauth_states()
    verifier, challenge = _pkce_pair()
    state = secrets.token_urlsafe(24)
    _OAUTH_STATES[state] = {
        "user_id": uid,
        "provider": provider,
        "verifier": verifier,
        "client_id": client_id,
        "client_secret": _provider_client_secret(provider),
        "redirect_uri": body.redirectUri.strip(),
        "created_at": int(time.time()),
    }

    if provider == "spotify":
        params = {
            "client_id": client_id,
            "response_type": "code",
            "redirect_uri": body.redirectUri.strip(),
            "state": state,
            "code_challenge_method": "S256",
            "code_challenge": challenge,
            "scope": "user-library-read user-library-modify playlist-read-private playlist-read-collaborative playlist-modify-private playlist-modify-public user-follow-read",
        }
        url = f"https://accounts.spotify.com/authorize?{urllib.parse.urlencode(params)}"
    else:
        params = {
            "client_id": client_id,
            "response_type": "code",
            "redirect_uri": body.redirectUri.strip(),
            "state": state,
            "code_challenge_method": "S256",
            "code_challenge": challenge,
            "access_type": "offline",
            "prompt": "consent",
            "scope": "https://www.googleapis.com/auth/youtube https://www.googleapis.com/auth/userinfo.profile",
        }
        url = f"https://accounts.google.com/o/oauth2/v2/auth?{urllib.parse.urlencode(params)}"

    return {"authorizeUrl": url, "state": state, "provider": provider}


@router.post("/oauth/exchange")
async def exchange_oauth(body: OAuthExchangeBody, request: Request) -> Dict[str, Any]:
    uid = auth.get_current_user_id(request)
    pending = _OAUTH_STATES.get(body.state)
    if not pending or pending.get("user_id") != uid:
        raise HTTPException(status_code=400, detail="OAuth session expired or invalid state. Please connect again.")
    _OAUTH_STATES.pop(body.state, None)

    provider = pending["provider"]
    client_id = pending["client_id"]
    client_secret = pending.get("client_secret") or ""
    verifier = pending["verifier"]
    redirect_uri = body.redirectUri.strip() or pending["redirect_uri"]

    async with httpx.AsyncClient(timeout=18.0, follow_redirects=True) as client:
        if provider == "spotify":
            token_data = {
                "grant_type": "authorization_code",
                "code": body.code,
                "redirect_uri": redirect_uri,
                "client_id": client_id,
                "code_verifier": verifier,
            }
            if client_secret:
                token_data["client_secret"] = client_secret
            tr = await client.post("https://accounts.spotify.com/api/token", data=token_data)
            if tr.status_code != 200:
                raise HTTPException(status_code=400, detail=f"Spotify OAuth failed: {tr.text[:240]}")
            tok = tr.json()
            access = tok["access_token"]
            refresh = tok.get("refresh_token") or ""
            expires_at = int(time.time()) + int(tok.get("expires_in") or 3600)
            headers = {"Authorization": f"Bearer {access}"}

            me_res = await client.get("https://api.spotify.com/v1/me", headers=headers)
            me = me_res.json() if me_res.status_code == 200 else {}
            display_name = me.get("display_name") or me.get("id") or "Spotify Listener"
            avatar = ((me.get("images") or [{}])[0] or {}).get("url", "")
            await asyncio.to_thread(db.upsert_oauth_connection, uid, "spotify", access, refresh, client_id, display_name, avatar, expires_at)

            collections = await _fetch_spotify_library(client, headers)
            return {"provider": "spotify", "profile": {"displayName": display_name, "avatarUrl": avatar}, "collections": collections}

        else:
            token_data = {
                "grant_type": "authorization_code",
                "code": body.code,
                "redirect_uri": redirect_uri,
                "client_id": client_id,
                "code_verifier": verifier,
            }
            if client_secret:
                token_data["client_secret"] = client_secret
            tr = await client.post("https://oauth2.googleapis.com/token", data=token_data)
            if tr.status_code != 200:
                raise HTTPException(status_code=400, detail=f"Google OAuth failed: {tr.text[:240]}")
            tok = tr.json()
            access = tok["access_token"]
            refresh = tok.get("refresh_token") or ""
            expires_at = int(time.time()) + int(tok.get("expires_in") or 3600)
            headers = {"Authorization": f"Bearer {access}"}

            me_res = await client.get("https://www.googleapis.com/oauth2/v2/userinfo", headers=headers)
            me = me_res.json() if me_res.status_code == 200 else {}
            display_name = me.get("name") or "YouTube Listener"
            avatar = me.get("picture") or ""
            await asyncio.to_thread(db.upsert_oauth_connection, uid, "youtube_music", access, refresh, client_id, display_name, avatar, expires_at)

            collections = await _fetch_youtube_library(client, headers)
            return {"provider": "youtube_music", "profile": {"displayName": display_name, "avatarUrl": avatar}, "collections": collections}


async def _ensure_valid_oauth_token(uid: str, provider: str, conn_row: Dict[str, Any]) -> Dict[str, Any]:
    expires_at = int(conn_row.get("expires_at") or 0)
    refresh_token = str(conn_row.get("refresh_token") or "").strip()
    if not refresh_token or (expires_at and expires_at > int(time.time()) + 60):
        return conn_row

    client_id = str(conn_row.get("client_id") or "").strip() or _provider_client_id(provider)
    client_secret = _provider_client_secret(provider)
    if not client_id:
        return conn_row

    token_url = "https://accounts.spotify.com/api/token" if provider == "spotify" else "https://oauth2.googleapis.com/token"
    payload: Dict[str, str] = {
        "grant_type": "refresh_token",
        "refresh_token": refresh_token,
        "client_id": client_id,
    }
    if client_secret:
        payload["client_secret"] = client_secret

    try:
        async with httpx.AsyncClient(timeout=12.0, follow_redirects=True) as client:
            res = await client.post(token_url, data=payload)
            if res.status_code != 200:
                return conn_row
            tok = res.json()
            new_access = tok.get("access_token")
            if not new_access:
                return conn_row
            new_refresh = tok.get("refresh_token") or refresh_token
            new_exp = int(time.time()) + int(tok.get("expires_in") or 3600)
            await asyncio.to_thread(
                db.upsert_oauth_connection,
                uid,
                provider,
                new_access,
                new_refresh,
                client_id,
                str(conn_row.get("display_name") or ""),
                str(conn_row.get("avatar_url") or ""),
                new_exp,
            )
            updated = dict(conn_row)
            updated["access_token"] = new_access
            updated["refresh_token"] = new_refresh
            updated["expires_at"] = new_exp
            return updated
    except Exception:
        return conn_row


@router.get("/oauth/{provider}/library")
async def load_connected_library(provider: str, request: Request) -> Dict[str, Any]:
    uid = auth.get_current_user_id(request)
    conn_row = await asyncio.to_thread(db.get_oauth_connection, uid, provider)
    if not conn_row:
        raise HTTPException(status_code=404, detail=f"{provider} account is not connected yet")
    conn_row = await _ensure_valid_oauth_token(uid, provider, conn_row)
    headers = {"Authorization": f"Bearer {conn_row['access_token']}"}
    async with httpx.AsyncClient(timeout=18.0, follow_redirects=True) as client:
        if provider == "spotify":
            collections = await _fetch_spotify_library(client, headers)
        elif provider == "youtube_music":
            collections = await _fetch_youtube_library(client, headers)
        else:
            raise HTTPException(status_code=400, detail="Unsupported OAuth provider")
    return {
        "provider": provider,
        "profile": {"displayName": conn_row.get("display_name"), "avatarUrl": conn_row.get("avatar_url")},
        "collections": collections,
    }


@router.delete("/oauth/{provider}")
def disconnect_oauth(provider: str, request: Request) -> Dict[str, bool]:
    uid = auth.get_current_user_id(request)
    db.delete_oauth_connection(uid, provider)
    return {"ok": True}


async def _fetch_spotify_library(client: httpx.AsyncClient, headers: Dict[str, str]) -> List[Dict[str, Any]]:
    collections: List[Dict[str, Any]] = []

    # 1. Liked Songs (up to 100 recent for responsive transfer)
    liked_tracks: List[Dict[str, Any]] = []
    next_url: Optional[str] = "https://api.spotify.com/v1/me/tracks?limit=50"
    while next_url and len(liked_tracks) < 100:
        r = await client.get(next_url, headers=headers)
        if r.status_code != 200:
            break
        d = r.json()
        for item in d.get("items") or []:
            t = item.get("track") or {}
            if t.get("name"):
                liked_tracks.append(_map_spotify_api_track(t))
        next_url = d.get("next")
    if liked_tracks:
        collections.append({
            "id": "spotify-liked-songs",
            "kind": "liked",
            "name": "Liked Songs",
            "imageUrl": liked_tracks[0].get("imageUrl", ""),
            "trackCount": len(liked_tracks),
            "tracks": liked_tracks,
        })

    # 2. Playlists
    pr = await client.get("https://api.spotify.com/v1/me/playlists?limit=25", headers=headers)
    if pr.status_code == 200:
        for pl in (pr.json().get("items") or []):
            pid = pl.get("id")
            if not pid:
                continue
            tr = await client.get(f"https://api.spotify.com/v1/playlists/{pid}/tracks?limit=60", headers=headers)
            pl_tracks: List[Dict[str, Any]] = []
            if tr.status_code == 200:
                for it in tr.json().get("items") or []:
                    t = it.get("track") or {}
                    if t.get("name"):
                        pl_tracks.append(_map_spotify_api_track(t))
            collections.append({
                "id": f"sp-pl-{pid}",
                "kind": "playlist",
                "name": pl.get("name") or "Spotify Playlist",
                "imageUrl": ((pl.get("images") or [{}])[0] or {}).get("url", ""),
                "trackCount": len(pl_tracks) or (pl.get("tracks") or {}).get("total", 0),
                "tracks": pl_tracks,
            })

    # 3. Saved Albums
    ar = await client.get("https://api.spotify.com/v1/me/albums?limit=15", headers=headers)
    if ar.status_code == 200:
        for item in (ar.json().get("items") or []):
            alb = item.get("album") or {}
            alb_name = alb.get("name") or "Album"
            alb_img = ((alb.get("images") or [{}])[0] or {}).get("url", "")
            alb_artist = ", ".join(a.get("name", "") for a in (alb.get("artists") or []) if a.get("name")) or "Artist"
            alb_tracks = [
                {
                    "title": t.get("name", ""),
                    "artist": ", ".join(a.get("name", "") for a in (t.get("artists") or []) if a.get("name")) or alb_artist,
                    "album": alb_name,
                    "durationMs": int(t.get("duration_ms") or 180000),
                    "imageUrl": alb_img,
                    "source": "spotify",
                }
                for t in ((alb.get("tracks") or {}).get("items") or [])
                if t.get("name")
            ]
            if alb_tracks:
                collections.append({
                    "id": f"sp-alb-{alb.get('id')}",
                    "kind": "album",
                    "name": f"{alb_name} — {alb_artist}",
                    "imageUrl": alb_img,
                    "trackCount": len(alb_tracks),
                    "tracks": alb_tracks,
                })

    # 4. Followed Artists (top picks mapped)
    fr = await client.get("https://api.spotify.com/v1/me/following?type=artist&limit=15", headers=headers)
    if fr.status_code == 200:
        artists_list = ((fr.json().get("artists") or {}).get("items") or [])
        if artists_list:
            artist_tracks = [
                {
                    "title": f"{a.get('name')} top hit",
                    "artist": a.get("name") or "Artist",
                    "album": "Followed Artist Mix",
                    "durationMs": 200000,
                    "imageUrl": ((a.get("images") or [{}])[0] or {}).get("url", ""),
                    "source": "spotify",
                }
                for a in artists_list
                if a.get("name")
            ]
            collections.append({
                "id": "sp-followed-artists",
                "kind": "artist",
                "name": f"Followed Artists ({len(artists_list)})",
                "imageUrl": ((artists_list[0].get("images") or [{}])[0] or {}).get("url", ""),
                "trackCount": len(artist_tracks),
                "tracks": artist_tracks,
            })

    return collections


def _map_spotify_api_track(t: Dict[str, Any]) -> Dict[str, Any]:
    alb = t.get("album") or {}
    return {
        "title": t.get("name") or "",
        "artist": ", ".join(a.get("name", "") for a in (t.get("artists") or []) if a.get("name")) or "Unknown Artist",
        "album": alb.get("name") or "",
        "durationMs": int(t.get("duration_ms") or 180000),
        "imageUrl": ((alb.get("images") or [{}])[0] or {}).get("url", ""),
        "source": "spotify",
    }


async def _fetch_youtube_library(client: httpx.AsyncClient, headers: Dict[str, str]) -> List[Dict[str, Any]]:
    collections: List[Dict[str, Any]] = []

    lr = await client.get("https://www.googleapis.com/youtube/v3/videos", params={"part": "snippet,contentDetails", "myRating": "like", "maxResults": 50}, headers=headers)
    if lr.status_code == 200:
        liked = []
        for item in lr.json().get("items") or []:
            sn = item.get("snippet") or {}
            vid = item.get("id")
            if not vid or not sn.get("title"):
                continue
            liked.append({
                "title": sn["title"],
                "artist": (sn.get("channelTitle") or "Artist").replace(" - Topic", ""),
                "album": "YouTube Likes",
                "durationMs": 200000,
                "imageUrl": ((sn.get("thumbnails") or {}).get("high") or {}).get("url", ""),
                "source": "youtube",
                "videoId": vid,
            })
        if liked:
            collections.append({
                "id": "yt-liked-songs",
                "kind": "liked",
                "name": "YouTube Music Liked Songs",
                "imageUrl": liked[0]["imageUrl"],
                "trackCount": len(liked),
                "tracks": liked,
            })

    pr = await client.get("https://www.googleapis.com/youtube/v3/playlists", params={"part": "snippet,contentDetails", "mine": "true", "maxResults": 25}, headers=headers)
    if pr.status_code == 200:
        for pl in pr.json().get("items") or []:
            pid = pl.get("id")
            sn = pl.get("snippet") or {}
            if not pid:
                continue
            ir = await client.get("https://www.googleapis.com/youtube/v3/playlistItems", params={"part": "snippet", "playlistId": pid, "maxResults": 50}, headers=headers)
            pl_tracks = []
            if ir.status_code == 200:
                for it in ir.json().get("items") or []:
                    isn = it.get("snippet") or {}
                    vid = (isn.get("resourceId") or {}).get("videoId")
                    if vid and isn.get("title") and isn["title"] != "Deleted video":
                        pl_tracks.append({
                            "title": isn["title"],
                            "artist": (isn.get("videoOwnerChannelTitle") or isn.get("channelTitle") or "Artist").replace(" - Topic", ""),
                            "album": sn.get("title") or "YouTube Playlist",
                            "durationMs": 200000,
                            "imageUrl": ((isn.get("thumbnails") or {}).get("high") or {}).get("url", ""),
                            "source": "youtube",
                            "videoId": vid,
                        })
            collections.append({
                "id": f"yt-pl-{pid}",
                "kind": "playlist",
                "name": sn.get("title") or "YouTube Playlist",
                "imageUrl": ((sn.get("thumbnails") or {}).get("high") or {}).get("url", ""),
                "trackCount": len(pl_tracks),
                "tracks": pl_tracks,
            })

    return collections


# ---------------- Zero-Key Public URL / File / Text Parser ----------------

@router.post("/parse")
async def parse_import_source(body: ParseImportBody) -> Dict[str, Any]:
    url = (body.url or "").strip()
    text = (body.text or "").strip()
    if url:
        return await _parse_url_source(url)
    if text:
        return _parse_text_or_file(text, body.filename or "", body.provider)
    raise HTTPException(status_code=400, detail="Provide a playlist/album URL or paste track list / upload CSV or JSON.")


_ALLOWED_SPOTIFY_HOSTS = ("spotify.com", "spotify.link")
_ALLOWED_YT_HOSTS = ("youtube.com", "youtu.be")
_ALLOWED_SAAVN_HOSTS = ("jiosaavn.com", "saavn.com")


def _parse_safe_http_url(raw_url: str) -> urllib.parse.ParseResult:
    parsed = urllib.parse.urlparse(raw_url.strip())
    host = (parsed.hostname or "").lower().rstrip(".")
    if parsed.scheme.lower() not in ("http", "https") or not host:
        raise HTTPException(status_code=400, detail="Invalid URL. Provide a valid https:// playlist or album link.")
    if host in ("localhost", "localhost.localdomain") or host.endswith((".local", ".internal")):
        raise HTTPException(status_code=400, detail="Unsupported internal host URL.")
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
            raise HTTPException(status_code=400, detail="Private or loopback IP URLs are not allowed.")
    except ValueError:
        pass
    return parsed


def _host_matches(host: Optional[str], domains: Tuple[str, ...]) -> bool:
    h = (host or "").lower().rstrip(".")
    return any(h == d or h.endswith(f".{d}") for d in domains)


async def _parse_url_source(url: str) -> Dict[str, Any]:
    parsed = _parse_safe_http_url(url)
    host = (parsed.hostname or "").lower().rstrip(".")

    # 1. Spotify public links (open.spotify.com or spotify.link)
    if _host_matches(host, _ALLOWED_SPOTIFY_HOSTS):
        resolved_url = url.strip()
        if _host_matches(host, ("spotify.link",)):
            async with httpx.AsyncClient(timeout=15.0, follow_redirects=False, headers={"User-Agent": "Mozilla/5.0"}) as short_client:
                for _ in range(5):
                    rr = await short_client.get(resolved_url)
                    if rr.status_code in (301, 302, 303, 307, 308) and rr.headers.get("location"):
                        next_url = urllib.parse.urljoin(resolved_url, rr.headers["location"])
                        next_parsed = _parse_safe_http_url(next_url)
                        if not _host_matches(next_parsed.hostname, _ALLOWED_SPOTIFY_HOSTS):
                            raise HTTPException(status_code=400, detail="Short link did not resolve to a valid Spotify URL.")
                        resolved_url = next_url
                        if _host_matches(next_parsed.hostname, ("spotify.com",)):
                            break
                        continue
                    resolved_url = str(rr.url)
                    break
            resolved_parsed = _parse_safe_http_url(resolved_url)
            if not _host_matches(resolved_parsed.hostname, ("spotify.com",)):
                raise HTTPException(status_code=400, detail="Short link did not resolve to a valid Spotify URL.")

        async with httpx.AsyncClient(timeout=15.0, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0"}) as client:
            m = re.search(r"open\.spotify\.com/(?:intl-[^/]+/)?(playlist|album|track)/([A-Za-z0-9]+)", resolved_url)
            if not m:
                raise HTTPException(status_code=400, detail="Unsupported Spotify URL. Use a playlist, album, or track share link.")
            kind, sid = m.group(1), m.group(2)
            embed_url = f"https://open.spotify.com/embed/{kind}/{sid}"
            er = await client.get(embed_url)
            if er.status_code != 200:
                raise HTTPException(status_code=400, detail=f"Could not read Spotify link (HTTP {er.status_code}).")
            nd = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', er.text, re.S)
            if not nd:
                raise HTTPException(status_code=400, detail="Could not extract tracks from Spotify embed page.")
            payload = json.loads(nd.group(1))
            entity = (((payload.get("props") or {}).get("pageProps") or {}).get("state") or {}).get("data", {}).get("entity") or {}
            title = entity.get("name") or entity.get("title") or "Spotify Import"
            cover = ""
            imgs = ((entity.get("visualIdentity") or {}).get("image") or [])
            if imgs:
                cover = imgs[0].get("url", "")
            elif entity.get("coverArt"):
                sources = (entity["coverArt"].get("sources") or [])
                if sources:
                    cover = sources[0].get("url", "")

            raw_list = entity.get("trackList") or ([] if kind != "track" else [entity])
            tracks = []
            for item in raw_list:
                tname = item.get("title") or item.get("name")
                if not tname:
                    continue
                tracks.append({
                    "title": tname,
                    "artist": item.get("subtitle") or "Artist",
                    "album": title if kind != "track" else tname,
                    "durationMs": int(item.get("duration") or 180000),
                    "imageUrl": cover,
                    "source": "spotify",
                })
            if not tracks:
                raise HTTPException(status_code=404, detail="No tracks found inside that Spotify link.")
            col_kind = "album" if kind == "album" else "playlist"
            return {
                "provider": "spotify",
                "sourceUrl": resolved_url,
                "collections": [{
                    "id": f"sp-{kind}-{sid}",
                    "kind": col_kind,
                    "name": title,
                    "imageUrl": cover,
                    "trackCount": len(tracks),
                    "tracks": tracks,
                }],
            }

    # 2. YouTube Music / YouTube URLs
    if _host_matches(host, _ALLOWED_YT_HOSTS):
        qs = urllib.parse.parse_qs(parsed.query)
        list_id = (qs.get("list") or [None])[0]
        if list_id:
            detail = await music_service.get_playlist_detail(list_id)
            if detail and detail.get("tracks"):
                pl = detail["playlist"]
                tracks = [
                    {
                        "id": t["id"],
                        "title": t["name"],
                        "artist": ", ".join(a["name"] for a in (t.get("artists") or [])),
                        "album": t.get("albumName") or pl["name"],
                        "durationMs": int(t.get("duration_ms") or 180000),
                        "imageUrl": ((t.get("images") or [{}])[0] or {}).get("url", ""),
                        "source": "youtube",
                        "videoId": t["id"],
                    }
                    for t in detail["tracks"]
                ]
                return {
                    "provider": "youtube_music",
                    "sourceUrl": url,
                    "collections": [{
                        "id": f"yt-pl-{list_id}",
                        "kind": "playlist",
                        "name": pl["name"],
                        "imageUrl": ((pl.get("images") or [{}])[0] or {}).get("url", ""),
                        "trackCount": len(tracks),
                        "tracks": tracks,
                    }],
                }
        vid = (qs.get("v") or [None])[0]
        if not vid and _host_matches(host, ("youtu.be",)):
            vid = parsed.path.strip("/").split("/")[0] or None
        if vid:
            info = await asyncio.wait_for(asyncio.to_thread(music_service.ytmusic.get_song, vid), timeout=12.0)
            vd = (info or {}).get("videoDetails") or {}
            title = vd.get("title") or "YouTube Track"
            artist = (vd.get("author") or "Artist").replace(" - Topic", "")
            thumb = ((vd.get("thumbnail") or {}).get("thumbnails") or [{}])[-1].get("url", "")
            return {
                "provider": "youtube_music",
                "sourceUrl": url,
                "collections": [{
                    "id": f"yt-trk-{vid}",
                    "kind": "playlist",
                    "name": title,
                    "imageUrl": thumb,
                    "trackCount": 1,
                    "tracks": [{
                        "id": vid,
                        "title": title,
                        "artist": artist,
                        "album": title,
                        "durationMs": int(vd.get("lengthSeconds") or 180) * 1000,
                        "imageUrl": thumb,
                        "source": "youtube",
                        "videoId": vid,
                    }],
                }],
            }
        raise HTTPException(status_code=400, detail="Could not read tracks from that YouTube / YouTube Music link.")

    # 3. JioSaavn public URLs
    if _host_matches(host, _ALLOWED_SAAVN_HOSTS):
        return await _parse_jiosaavn_url(url)

    raise HTTPException(status_code=400, detail="Unrecognized URL. Supported links: Spotify, YouTube Music, YouTube, or JioSaavn.")


async def _parse_jiosaavn_url(url: str) -> Dict[str, Any]:
    async with httpx.AsyncClient(timeout=14.0, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0"}) as client:
        # Try Sumit Saavn wrapper endpoints
        for endpoint in ("playlists", "albums", "songs"):
            try:
                r = await client.get(f"https://saavn.sumit.co/api/{endpoint}", params={"link": url})
                if r.status_code == 200:
                    payload = r.json()
                    data = payload.get("data")
                    if isinstance(data, list) and data:
                        data = data[0]
                    if isinstance(data, dict):
                        songs = data.get("songs") or ([data] if endpoint == "songs" else [])
                        if songs:
                            col_name = html.unescape(str(data.get("name") or data.get("title") or "JioSaavn Import"))
                            imgs = data.get("image") or []
                            cover = imgs[-1].get("url", "") if isinstance(imgs, list) and imgs else ""
                            tracks = []
                            for s in songs:
                                s_imgs = s.get("image") or []
                                s_cov = s_imgs[-1].get("url", "") if isinstance(s_imgs, list) and s_imgs else cover
                                artists = ", ".join(
                                    a.get("name", "")
                                    for a in ((s.get("artists") or {}).get("primary") or [])
                                    if a.get("name")
                                ) or "Artist"
                                tracks.append({
                                    "title": html.unescape(str(s.get("name") or "Track")),
                                    "artist": html.unescape(artists),
                                    "album": html.unescape(str(((s.get("album") or {}).get("name")) or col_name)),
                                    "durationMs": int(s.get("duration") or 180) * 1000,
                                    "imageUrl": s_cov,
                                    "source": "jiosaavn",
                                })
                            return {
                                "provider": "jiosaavn",
                                "sourceUrl": url,
                                "collections": [{
                                    "id": f"saavn-{endpoint}-{data.get('id') or uuid.uuid4().hex[:8]}",
                                    "kind": "album" if endpoint == "albums" else "playlist",
                                    "name": col_name,
                                    "imageUrl": cover,
                                    "trackCount": len(tracks),
                                    "tracks": tracks,
                                }],
                            }
            except Exception:
                continue

        # Fallback: direct jiosaavn webapi with token + ctx=web6dot0
        parsed_path = urllib.parse.urlparse(url).path
        m = re.search(r"/(?:featured|s/playlist|album|song)/(?:[^/]+/)*([A-Za-z0-9_-]+)$", parsed_path.rstrip("/"))
        if m:
            token = m.group(1)
            saavn_type = "album" if "/album/" in parsed_path else ("song" if "/song/" in parsed_path else "playlist")
            try:
                r2 = await client.get(
                    "https://www.jiosaavn.com/api.php",
                    params={
                        "__call": "webapi.get",
                        "token": token,
                        "type": saavn_type,
                        "includeMetaTags": "0",
                        "ctx": "web6dot0",
                        "_format": "json",
                        "_marker": "0",
                        "api_version": "4",
                    },
                )
                if r2.status_code == 200 and r2.text.strip().startswith("{"):
                    d2 = r2.json()
                    songs = d2.get("list") or d2.get("songs") or []
                    if songs:
                        title = html.unescape(str(d2.get("title") or "JioSaavn Import"))
                        cover = d2.get("image") or ""
                        tracks = [
                            {
                                "title": html.unescape(str(s.get("title") or s.get("song") or "")),
                                "artist": html.unescape(str(((s.get("more_info") or {}).get("music")) or s.get("subtitle") or "Artist")),
                                "album": title,
                                "durationMs": int(((s.get("more_info") or {}).get("duration")) or 180) * 1000,
                                "imageUrl": s.get("image") or cover,
                                "source": "jiosaavn",
                            }
                            for s in songs
                            if s.get("title") or s.get("song")
                        ]
                        if tracks:
                            return {
                                "provider": "jiosaavn",
                                "sourceUrl": url,
                                "collections": [{
                                    "id": f"saavn-{token}",
                                    "kind": "album" if saavn_type == "album" else "playlist",
                                    "name": title,
                                    "imageUrl": cover,
                                    "trackCount": len(tracks),
                                    "tracks": tracks,
                                }],
                            }
            except Exception:
                pass

    raise HTTPException(
        status_code=400,
        detail="Could not extract tracks from that JioSaavn URL. Paste song titles or verify the share link.",
    )


def _parse_text_or_file(raw_text: str, filename: str, provider: str) -> Dict[str, Any]:
    stripped = raw_text.strip()
    label = filename.rsplit(".", 1)[0] if filename else "Imported Music"

    # 1. JSON (Verve bundle, Spotify YourLibrary.json, generic tracks JSON)
    if stripped.startswith("{") or stripped.startswith("["):
        try:
            data = json.loads(stripped)
            collections: List[Dict[str, Any]] = []
            if isinstance(data, dict):
                liked = data.get("likedTracks") or data.get("tracks") or []
                if isinstance(liked, list) and liked:
                    tracks = [
                        {
                            "id": x.get("id") if isinstance(x, dict) else None,
                            "title": (x.get("title") or x.get("name") or x.get("track") or "") if isinstance(x, dict) else str(x),
                            "artist": (x.get("artist") or ", ".join(a.get("name", "") for a in (x.get("artists") or [])) or "Artist") if isinstance(x, dict) else "Artist",
                            "album": (x.get("album") or x.get("albumName") or "Imported") if isinstance(x, dict) else "Imported",
                            "durationMs": int((x.get("durationMs") or x.get("duration_ms") or 180000)) if isinstance(x, dict) else 180000,
                            "imageUrl": (x.get("imageUrl") or "") if isinstance(x, dict) else "",
                            "source": provider or "file",
                        }
                        for x in liked
                    ]
                    tracks = [t for t in tracks if t["title"]]
                    if tracks:
                        collections.append({
                            "id": "file-liked",
                            "kind": "liked",
                            "name": data.get("name") or "Liked Songs",
                            "imageUrl": tracks[0].get("imageUrl", ""),
                            "trackCount": len(tracks),
                            "tracks": tracks,
                        })
                for idx, pl in enumerate(data.get("playlists") or []):
                    if not isinstance(pl, dict):
                        continue
                    pl_tracks = [
                        {
                            "title": x.get("title") or x.get("name") or "",
                            "artist": x.get("artist") or "Artist",
                            "album": x.get("album") or pl.get("name") or "Playlist",
                            "durationMs": int(x.get("durationMs") or 180000),
                            "imageUrl": x.get("imageUrl") or "",
                            "source": provider or "file",
                        }
                        for x in (pl.get("tracks") or pl.get("items") or [])
                        if isinstance(x, dict) and (x.get("title") or x.get("name"))
                    ]
                    if pl_tracks:
                        collections.append({
                            "id": f"file-pl-{idx}",
                            "kind": "playlist",
                            "name": pl.get("name") or f"Imported Playlist {idx + 1}",
                            "imageUrl": "",
                            "trackCount": len(pl_tracks),
                            "tracks": pl_tracks,
                        })
            elif isinstance(data, list):
                tracks = [
                    {
                        "title": x.get("title") or x.get("name") or x.get("trackName") or "",
                        "artist": x.get("artist") or x.get("artistName") or "Artist",
                        "album": x.get("album") or "Imported",
                        "durationMs": int(x.get("durationMs") or 180000),
                        "imageUrl": x.get("imageUrl") or "",
                        "source": provider or "file",
                    }
                    for x in data
                    if isinstance(x, dict) and (x.get("title") or x.get("name") or x.get("trackName"))
                ]
                if tracks:
                    collections.append({
                        "id": "file-json-list",
                        "kind": "playlist",
                        "name": label,
                        "imageUrl": "",
                        "trackCount": len(tracks),
                        "tracks": tracks,
                    })
            if collections:
                return {"provider": provider or "file", "collections": collections}
        except Exception:
            pass

    # 2. CSV (Exportify / TuneMyMusic / Soundiiz / Apple / Amazon export)
    lines = [ln for ln in stripped.splitlines() if ln.strip()]
    if lines and ("," in lines[0] and any(h in lines[0].lower() for h in ("track", "title", "song", "artist"))):
        reader = csv.DictReader(io.StringIO(stripped))
        tracks = []
        for row in reader:
            low = {k.strip().lower(): (v or "").strip() for k, v in row.items() if k}
            title = low.get("track name") or low.get("title") or low.get("song") or low.get("name") or low.get("track") or ""
            artist = low.get("artist name(s)") or low.get("artist name") or low.get("artists") or low.get("artist") or "Artist"
            album = low.get("album name") or low.get("album") or label
            if title:
                tracks.append({
                    "title": title,
                    "artist": artist,
                    "album": album,
                    "durationMs": 180000,
                    "imageUrl": "",
                    "source": provider or "csv",
                })
        if tracks:
            return {
                "provider": provider or "file",
                "collections": [{
                    "id": "file-csv",
                    "kind": "playlist",
                    "name": label,
                    "imageUrl": "",
                    "trackCount": len(tracks),
                    "tracks": tracks,
                }],
            }

    # 3. Free text / M3U / "Artist - Song" lines
    tracks = []
    for ln in lines:
        if ln.startswith("#EXTM3U") or ln.startswith("#EXTINF"):
            if "," in ln and ln.startswith("#EXTINF"):
                ln = ln.split(",", 1)[1].strip()
            else:
                continue
        elif ln.startswith("#"):
            continue
        cleaned = re.sub(r"^\d+[\.\)]\s*", "", ln).strip()
        if " - " in cleaned:
            left, right = cleaned.split(" - ", 1)
            tracks.append({"title": right.strip(), "artist": left.strip(), "album": label, "durationMs": 180000, "imageUrl": "", "source": provider or "text"})
        elif " — " in cleaned:
            left, right = cleaned.split(" — ", 1)
            tracks.append({"title": right.strip(), "artist": left.strip(), "album": label, "durationMs": 180000, "imageUrl": "", "source": provider or "text"})
        elif cleaned:
            tracks.append({"title": cleaned, "artist": "Unknown Artist", "album": label, "durationMs": 180000, "imageUrl": "", "source": provider or "text"})

    if not tracks:
        raise HTTPException(status_code=400, detail="No valid song rows could be parsed.")

    return {
        "provider": provider or "text",
        "collections": [{
            "id": "free-text",
            "kind": "playlist",
            "name": label if filename else "My Imported Mix",
            "imageUrl": "",
            "trackCount": len(tracks[:120]),
            "tracks": tracks[:120],
        }],
    }


# ---------------- Commit Transfer to Verve & Continuous Sync ----------------

async def _resolve_single_track(sem: asyncio.Semaphore, raw: ImportTrackRaw) -> Optional[Dict[str, Any]]:
    if raw.videoId:
        artist_id_num = music_service._stable_hash_int(raw.artist)
        return {
            "id": raw.videoId,
            "name": raw.title,
            "uri": f"spotify:track:{raw.videoId}",
            "albumId": f"yt-alb-{raw.videoId}",
            "albumName": raw.album or raw.title,
            "artists": [{"id": f"art-{artist_id_num}", "name": raw.artist, "uri": f"spotify:artist:{artist_id_num}"}],
            "duration_ms": raw.durationMs or 180000,
            "explicit": False,
            "track_number": 1,
            "playCount": 5000000,
            "images": [{"url": raw.imageUrl, "width": 600, "height": 600}] if raw.imageUrl else [],
            "accentColor": music_service.pick_accent(raw.title),
            "previewUrl": f"/api/stream/{raw.videoId}",
            "genre": "Full Audio",
            "source": raw.source or "youtube",
            "lyrics": [],
        }

    q = f"{raw.title} {'' if raw.artist in ('Unknown Artist', 'Artist') else raw.artist}".strip()
    if not q:
        return None
    async with sem:
        try:
            hits = await asyncio.wait_for(asyncio.to_thread(music_service.ytmusic.search, q, filter="songs", limit=1), timeout=12.0)
            if not hits:
                hits = await asyncio.wait_for(asyncio.to_thread(music_service.ytmusic.search, q, filter="videos", limit=1), timeout=12.0)
            if hits:
                mapped = music_service.map_yt_song(hits[0])
                if mapped:
                    if raw.imageUrl and not mapped.get("images"):
                        mapped["images"] = [{"url": raw.imageUrl, "width": 600, "height": 600}]
                    return mapped
        except Exception:
            pass
    return None


def _persist_commit_results(
    uid: str,
    body: CommitImportBody,
    resolved_tracks_by_key: Dict[str, Dict[str, Any]],
) -> Dict[str, Any]:
    liked_ids_added: List[str] = []
    created_playlists: List[Dict[str, Any]] = []
    hydrated_tracks: List[Dict[str, Any]] = []
    sync_targets_to_save: List[Tuple[str, str, int]] = []  # (label, target_playlist_id, track_count)

    for col in body.collections:
        col_track_ids: List[str] = []
        col_matched_tracks: List[Dict[str, Any]] = []
        for trk in col.tracks[:100]:
            key = f"{trk.title.lower()}::{trk.artist.lower()}"
            matched = resolved_tracks_by_key.get(key)
            if not matched:
                continue
            hydrated_tracks.append(matched)
            col_matched_tracks.append(matched)
            col_track_ids.append(matched["id"])
            db.upsert_entity("track", matched["id"], matched)
            if body.addToLikedSongs or col.kind == "liked":
                db.add_user_like_if_missing(uid, matched["id"], matched)
                if matched["id"] not in liked_ids_added:
                    liked_ids_added.append(matched["id"])

        if body.savePlaylists and col_track_ids and col.kind != "liked":
            pl_id = f"pl-user-{uuid.uuid4().hex[:10]}"
            col_first_img = (((col_matched_tracks[0].get("images") or [{}])[0] or {}).get("url", "") if col_matched_tracks else "")
            cover = col.imageUrl or col_first_img
            created = db.create_user_playlist(
                uid,
                pl_id,
                col.name,
                f"Imported from {body.provider} into Verve",
                music_service.pick_accent(col.name),
                cover,
            )
            for tid in col_track_ids:
                db.mutate_playlist_track(uid, pl_id, tid, add=True)
            created["trackIds"] = col_track_ids
            created_playlists.append(created)
            sync_targets_to_save.append((col.name, pl_id, len(col_track_ids)))

    saved_syncs: List[Dict[str, Any]] = []
    if body.keepSynced and (body.sourceUrl or body.provider in ("spotify", "youtube_music")):
        if body.savePlaylists and sync_targets_to_save:
            for label, target_pl_id, cnt in sync_targets_to_save:
                sync_id = f"sync-{uuid.uuid4().hex[:10]}"
                saved_syncs.append(
                    db.upsert_sync_source(
                        sync_id=sync_id,
                        user_id=uid,
                        provider=body.provider,
                        source_label=label,
                        source_url=body.sourceUrl or "",
                        target_kind="playlist",
                        target_playlist_id=target_pl_id,
                        last_track_count=cnt,
                    )
                )
        else:
            sync_id = f"sync-{uuid.uuid4().hex[:10]}"
            label = body.collections[0].name if body.collections else body.provider
            saved_syncs.append(
                db.upsert_sync_source(
                    sync_id=sync_id,
                    user_id=uid,
                    provider=body.provider,
                    source_label=label,
                    source_url=body.sourceUrl or "",
                    target_kind="playlist" if body.savePlaylists else "liked",
                    target_playlist_id=created_playlists[0]["id"] if created_playlists else "",
                    last_track_count=len(hydrated_tracks),
                )
            )

    return {
        "likedIdsAdded": liked_ids_added,
        "createdPlaylists": created_playlists,
        "hydratedTracks": hydrated_tracks,
        "syncSource": saved_syncs[0] if saved_syncs else None,
        "syncSources": saved_syncs,
    }


async def _commit_import_for_user(uid: str, body: CommitImportBody) -> Dict[str, Any]:
    sem = asyncio.Semaphore(6)
    resolved_tracks_by_key: Dict[str, Dict[str, Any]] = {}
    all_raw: List[ImportTrackRaw] = []
    for col in body.collections:
        for trk in col.tracks[:100]:
            all_raw.append(trk)

    async def _map_unique(trk: ImportTrackRaw) -> None:
        key = f"{trk.title.lower()}::{trk.artist.lower()}"
        if key in resolved_tracks_by_key:
            return
        matched = await _resolve_single_track(sem, trk)
        if matched:
            resolved_tracks_by_key[key] = matched

    seen_keys = set()
    unique_raw: List[ImportTrackRaw] = []
    for trk in all_raw:
        k = f"{trk.title.lower()}::{trk.artist.lower()}"
        if k not in seen_keys:
            seen_keys.add(k)
            unique_raw.append(trk)

    await asyncio.gather(*(_map_unique(t) for t in unique_raw[:120]))
    persisted = await asyncio.to_thread(_persist_commit_results, uid, body, resolved_tracks_by_key)
    deduped_map = {t["id"]: t for t in persisted["hydratedTracks"]}
    return {
        "matchedCount": len(deduped_map),
        "requestedCount": len(unique_raw),
        "truncated": len(unique_raw) > 120,
        "likedTrackIdsAdded": persisted["likedIdsAdded"],
        "createdPlaylists": persisted["createdPlaylists"],
        "hydratedTracks": list(deduped_map.values()),
        "syncSource": persisted["syncSource"],
        "syncSources": persisted["syncSources"],
    }


@router.post("/commit")
async def commit_import(body: CommitImportBody, request: Request) -> Dict[str, Any]:
    uid = auth.get_current_user_id(request)
    return await _commit_import_for_user(uid, body)


@router.get("/syncs")
def list_syncs(request: Request) -> Dict[str, Any]:
    uid = auth.get_current_user_id(request)
    return {"syncs": db.list_sync_sources(uid)}


async def _run_single_sync_row(uid: str, target: Dict[str, Any], request: Request) -> Dict[str, Any]:
    if target["sourceUrl"]:
        parsed = await _parse_url_source(target["sourceUrl"])
        cols = [ImportCollectionSelected(**c) for c in parsed["collections"]]
    elif target["provider"] in ("spotify", "youtube_music"):
        lib = await load_connected_library(target["provider"], request)
        all_cols = [ImportCollectionSelected(**c) for c in lib["collections"] if c.get("tracks")]
        if target["targetKind"] == "playlist" and target.get("sourceLabel"):
            matched_cols = [c for c in all_cols if c.name.strip().lower() == str(target["sourceLabel"]).strip().lower()]
            cols = matched_cols or all_cols
        else:
            cols = all_cols
    else:
        raise HTTPException(status_code=400, detail="Sync source requires a valid URL or connected OAuth")

    target_pl_id = str(target.get("targetPlaylistId") or "").strip()
    wants_playlist = target["targetKind"] == "playlist"
    result = await _commit_import_for_user(
        uid,
        CommitImportBody(
            provider=target["provider"],
            sourceUrl=target["sourceUrl"],
            addToLikedSongs=(target["targetKind"] == "liked"),
            savePlaylists=(wants_playlist and not target_pl_id),
            keepSynced=False,
            collections=cols,
        ),
    )

    def _finalize_sync() -> str:
        pl_id = target_pl_id
        if wants_playlist:
            if pl_id:
                for trk in result.get("hydratedTracks") or []:
                    db.mutate_playlist_track(uid, pl_id, trk["id"], add=True, track_payload=trk)
            elif result.get("createdPlaylists"):
                pl_id = result["createdPlaylists"][0]["id"]
        db.upsert_sync_source(
            sync_id=target["id"],
            user_id=uid,
            provider=target["provider"],
            source_label=target["sourceLabel"],
            source_url=target["sourceUrl"],
            target_kind=target["targetKind"],
            target_playlist_id=pl_id,
            last_track_count=result["matchedCount"],
        )
        return pl_id

    final_pl_id = await asyncio.to_thread(_finalize_sync)
    if wants_playlist and final_pl_id:
        result["updatedPlaylistId"] = final_pl_id
    return result


@router.post("/syncs/run-all")
async def run_all_saved_syncs(request: Request) -> Dict[str, Any]:
    uid = auth.get_current_user_id(request)
    syncs = await asyncio.to_thread(db.list_sync_sources, uid)
    if not syncs:
        return {
            "syncedSourcesCount": 0,
            "matchedCount": 0,
            "likedTrackIdsAdded": [],
            "createdPlaylists": [],
            "updatedPlaylistIds": [],
            "hydratedTracks": [],
            "errors": [],
        }

    sem = asyncio.Semaphore(4)

    async def _bounded_run(row: Dict[str, Any]) -> Dict[str, Any]:
        async with sem:
            return await _run_single_sync_row(uid, row, request)

    outcomes = await asyncio.gather(*(_bounded_run(row) for row in syncs), return_exceptions=True)

    liked_added: List[str] = []
    created_playlists: List[Dict[str, Any]] = []
    updated_pl_ids: List[str] = []
    hydrated_by_id: Dict[str, Dict[str, Any]] = {}
    errors: List[Dict[str, str]] = []
    succeeded = 0

    for row, out in zip(syncs, outcomes):
        if isinstance(out, Exception):
            errors.append({"syncId": row["id"], "label": row.get("sourceLabel") or row["provider"], "detail": str(out)})
            continue
        succeeded += 1
        for tid in out.get("likedTrackIdsAdded") or []:
            if tid not in liked_added:
                liked_added.append(tid)
        created_playlists.extend(out.get("createdPlaylists") or [])
        if out.get("updatedPlaylistId") and out["updatedPlaylistId"] not in updated_pl_ids:
            updated_pl_ids.append(out["updatedPlaylistId"])
        for trk in out.get("hydratedTracks") or []:
            hydrated_by_id[trk["id"]] = trk

    return {
        "syncedSourcesCount": succeeded,
        "totalSourcesCount": len(syncs),
        "matchedCount": len(hydrated_by_id),
        "likedTrackIdsAdded": liked_added,
        "createdPlaylists": created_playlists,
        "updatedPlaylistIds": updated_pl_ids,
        "hydratedTracks": list(hydrated_by_id.values()),
        "errors": errors,
    }


@router.post("/syncs/{sync_id}/run")
async def run_saved_sync(sync_id: str, request: Request) -> Dict[str, Any]:
    uid = auth.get_current_user_id(request)
    syncs = await asyncio.to_thread(db.list_sync_sources, uid)
    target = next((s for s in syncs if s["id"] == sync_id), None)
    if not target:
        raise HTTPException(status_code=404, detail="Sync source not found")
    return await _run_single_sync_row(uid, target, request)


@router.delete("/syncs/{sync_id}")
def remove_sync(sync_id: str, request: Request) -> Dict[str, bool]:
    uid = auth.get_current_user_id(request)
    db.delete_sync_source(uid, sync_id)
    return {"ok": True}


# ---------------- Reverse Transfer / Export FROM Verve ----------------

async def _push_to_provider_for_user(uid: str, provider: str, body: PushExportBody) -> Dict[str, Any]:
    conn_row = await asyncio.to_thread(db.get_oauth_connection, uid, provider)
    if not conn_row:
        raise HTTPException(
            status_code=400,
            detail=f"Connect your {provider} account via OAuth first, or use CSV/Tracklist export.",
        )

    conn_row = await _ensure_valid_oauth_token(uid, provider, conn_row)
    headers = {"Authorization": f"Bearer {conn_row['access_token']}", "Content-Type": "application/json"}
    pushed = 0
    lookup_sem = asyncio.Semaphore(5)
    async with httpx.AsyncClient(timeout=20.0, follow_redirects=True) as client:
        if provider == "spotify":
            pl_res = await client.post(
                "https://api.spotify.com/v1/me/playlists",
                headers=headers,
                json={"name": body.playlistName, "description": "Synced from Verve", "public": False},
            )
            if pl_res.status_code == 401:
                raise HTTPException(status_code=401, detail="Spotify OAuth token expired. Reconnect Spotify.")
            if pl_res.status_code not in (200, 201):
                raise HTTPException(status_code=400, detail=f"Could not create Spotify playlist: {pl_res.text[:180]}")
            pl = pl_res.json()

            async def _find_sp_uri(trk: ImportTrackRaw) -> Optional[str]:
                q = f"track:{trk.title} artist:{trk.artist}" if trk.artist else trk.title
                async with lookup_sem:
                    try:
                        sr = await client.get(
                            "https://api.spotify.com/v1/search",
                            params={"q": q, "type": "track", "limit": 1},
                            headers=headers,
                        )
                        items = ((sr.json().get("tracks") or {}).get("items") or []) if sr.status_code == 200 else []
                        if items and items[0].get("uri"):
                            return str(items[0]["uri"])
                    except Exception:
                        pass
                return None

            found_uris = await asyncio.gather(*(_find_sp_uri(trk) for trk in body.tracks[:100]))
            uris = [u for u in found_uris if u]
            for i in range(0, len(uris), 100):
                batch = uris[i : i + 100]
                add_res = await client.post(f"https://api.spotify.com/v1/playlists/{pl['id']}/tracks", headers=headers, json={"uris": batch})
                if add_res.status_code in (200, 201):
                    pushed += len(batch)
            return {
                "provider": "spotify",
                "pushedCount": pushed,
                "playlistName": body.playlistName,
                "externalUrl": (pl.get("external_urls") or {}).get("spotify", ""),
            }

        elif provider == "youtube_music":
            pl_res = await client.post(
                "https://www.googleapis.com/youtube/v3/playlists",
                params={"part": "snippet,status"},
                headers=headers,
                json={"snippet": {"title": body.playlistName, "description": "Synced from Verve"}, "status": {"privacyStatus": "private"}},
            )
            if pl_res.status_code not in (200, 201):
                raise HTTPException(status_code=400, detail=f"Could not create YouTube playlist: {pl_res.text[:180]}")
            yt_pl = pl_res.json()
            yt_pl_id = yt_pl["id"]

            async def _resolve_yt_vid(trk: ImportTrackRaw) -> Optional[str]:
                vid = trk.videoId
                if vid and not vid.startswith(("trk-", "trl-")):
                    return vid
                q = f"{trk.title} {trk.artist}".strip()
                if not q:
                    return None
                async with lookup_sem:
                    try:
                        hits = await asyncio.wait_for(
                            asyncio.to_thread(music_service.ytmusic.search, q, filter="songs", limit=1),
                            timeout=12.0,
                        )
                        if hits:
                            return hits[0].get("videoId")
                    except Exception:
                        pass
                return None

            resolved_vids = await asyncio.gather(*(_resolve_yt_vid(trk) for trk in body.tracks[:50]))
            for vid in resolved_vids:
                if vid:
                    ir = await client.post(
                        "https://www.googleapis.com/youtube/v3/playlistItems",
                        params={"part": "snippet"},
                        headers=headers,
                        json={"snippet": {"playlistId": yt_pl_id, "resourceId": {"kind": "youtube#video", "videoId": vid}}},
                    )
                    if ir.status_code in (200, 201):
                        pushed += 1
            return {
                "provider": "youtube_music",
                "pushedCount": pushed,
                "playlistName": body.playlistName,
                "externalUrl": f"https://music.youtube.com/playlist?list={yt_pl_id}",
            }

    raise HTTPException(status_code=400, detail="Unsupported push provider")


@router.post("/push/{provider}")
async def push_to_external_provider(provider: str, body: PushExportBody, request: Request) -> Dict[str, Any]:
    uid = auth.get_current_user_id(request)
    return await _push_to_provider_for_user(uid, provider, body)


@router.post("/parallel-transfer")
async def run_parallel_cross_platform_transfer(body: ParallelTransferBody, request: Request) -> Dict[str, Any]:
    """Execute inbound sync/import AND outbound multi-app transfer/export concurrently."""
    uid = auth.get_current_user_id(request)
    t0 = time.perf_counter()

    async def _run_inbound() -> Dict[str, Any]:
        combined_liked: List[str] = []
        combined_playlists: List[Dict[str, Any]] = []
        updated_pl_ids: List[str] = []
        hydrated_map: Dict[str, Dict[str, Any]] = {}
        inbound_errors: List[Dict[str, str]] = []
        synced_count = 0

        subtasks = []
        if body.inbound is not None:
            subtasks.append(("inbound-commit", _commit_import_for_user(uid, body.inbound)))
        if body.inboundUrl:
            async def _import_from_url() -> Dict[str, Any]:
                parsed = await _parse_url_source(body.inboundUrl or "")
                cols = [ImportCollectionSelected(**c) for c in parsed["collections"]]
                return await _commit_import_for_user(
                    uid,
                    CommitImportBody(
                        provider=parsed.get("provider") or "external",
                        sourceUrl=parsed.get("sourceUrl") or body.inboundUrl,
                        addToLikedSongs=True,
                        savePlaylists=True,
                        keepSynced=True,
                        collections=cols,
                    ),
                )
            subtasks.append(("inbound-url", _import_from_url()))
        if body.runSavedSyncs:
            subtasks.append(("saved-syncs", run_all_saved_syncs(request)))

        if not subtasks:
            return {
                "syncedSourcesCount": 0,
                "matchedCount": 0,
                "likedTrackIdsAdded": [],
                "createdPlaylists": [],
                "updatedPlaylistIds": [],
                "hydratedTracks": [],
                "errors": [],
            }

        results = await asyncio.gather(*(coro for _, coro in subtasks), return_exceptions=True)
        for (label, _), res in zip(subtasks, results):
            if isinstance(res, Exception):
                inbound_errors.append({"source": label, "detail": str(res)})
                continue
            synced_count += int(res.get("syncedSourcesCount") or (1 if res.get("matchedCount", 0) > 0 else 0))
            for tid in res.get("likedTrackIdsAdded") or []:
                if tid not in combined_liked:
                    combined_liked.append(tid)
            combined_playlists.extend(res.get("createdPlaylists") or [])
            for uid_pl in res.get("updatedPlaylistIds") or ([res["updatedPlaylistId"]] if res.get("updatedPlaylistId") else []):
                if uid_pl not in updated_pl_ids:
                    updated_pl_ids.append(uid_pl)
            for trk in res.get("hydratedTracks") or []:
                hydrated_map[trk["id"]] = trk
            inbound_errors.extend(res.get("errors") or [])

        return {
            "syncedSourcesCount": synced_count,
            "matchedCount": len(hydrated_map),
            "likedTrackIdsAdded": combined_liked,
            "createdPlaylists": combined_playlists,
            "updatedPlaylistIds": updated_pl_ids,
            "hydratedTracks": list(hydrated_map.values()),
            "errors": inbound_errors,
        }

    async def _run_outbound() -> Dict[str, Any]:
        if not body.outboundTargets:
            return {"results": [], "errors": []}

        async def _dispatch_one(target: ParallelOutboundTarget) -> Dict[str, Any]:
            prov = target.provider.strip().lower()
            if prov in ("csv", "json", "txt"):
                return await asyncio.to_thread(
                    generate_portable_export,
                    ExportFileBody(format=prov, name=target.playlistName, tracks=target.tracks),
                )
            return await _push_to_provider_for_user(
                uid,
                prov,
                PushExportBody(provider=prov, playlistName=target.playlistName, tracks=target.tracks),
            )

        outcomes = await asyncio.gather(*(_dispatch_one(t) for t in body.outboundTargets), return_exceptions=True)
        ok_results: List[Dict[str, Any]] = []
        out_errors: List[Dict[str, str]] = []
        for target, out in zip(body.outboundTargets, outcomes):
            if isinstance(out, Exception):
                detail = out.detail if isinstance(out, HTTPException) else str(out)
                out_errors.append({"provider": target.provider, "playlistName": target.playlistName, "detail": str(detail)})
            else:
                ok_results.append(out)
        return {"results": ok_results, "errors": out_errors}

    inbound_res, outbound_res = await asyncio.gather(_run_inbound(), _run_outbound())
    elapsed_ms = int((time.perf_counter() - t0) * 1000)
    return {
        "parallel": True,
        "elapsedMs": elapsed_ms,
        "inbound": inbound_res,
        "outbound": outbound_res,
    }


@router.post("/export")
def generate_portable_export(body: ExportFileBody) -> Dict[str, Any]:
    fmt = body.format.lower().strip()
    if fmt == "json":
        content = json.dumps(
            {
                "app": "Verve",
                "name": body.name,
                "exportedAt": int(time.time()),
                "tracks": [t.model_dump() for t in body.tracks],
            },
            indent=2,
        )
        return {"filename": "verve-library-export.json", "mimeType": "application/json", "content": content}

    if fmt == "txt":
        content = "\n".join(f"{t.artist} - {t.title}" for t in body.tracks)
        return {"filename": "verve-tracklist.txt", "mimeType": "text/plain", "content": content}

    # TuneMyMusic / Soundiiz / Spotify Exportify-compatible CSV
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Track Name", "Artist Name(s)", "Album Name", "Duration (ms)", "Source"])
    for t in body.tracks:
        writer.writerow([t.title, t.artist, t.album or body.name, t.durationMs, t.source])
    return {"filename": "verve-library-export.csv", "mimeType": "text/csv", "content": buf.getvalue()}
