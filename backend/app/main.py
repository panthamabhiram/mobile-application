import secrets
import uuid
from typing import Any, Dict, List, Optional

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app import auth, db
from app.services import music_service

app = FastAPI(title="Verve Music Production Backend", version="2.1.0")

# Persistent keep-alive connection pool for fast audio Range streaming
stream_client = httpx.AsyncClient(
    follow_redirects=True,
    timeout=30.0,
    limits=httpx.Limits(max_connections=40, max_keepalive_connections=20),
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "https://music-app-verve-964u.vercel.app",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "*",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
async def root_health() -> Dict[str, Any]:
    return {"status": "ok", "service": "Verve Music Backend", "version": "2.1.0"}


@app.on_event("startup")
def on_startup() -> None:
    db.init_db()


@app.on_event("shutdown")
async def on_shutdown() -> None:
    await stream_client.aclose()


class PrefetchBody(BaseModel):
    videoIds: List[str]


@app.post("/api/prefetch")
async def prefetch_streams(body: PrefetchBody) -> Dict[str, Any]:
    music_service.schedule_prefetch(body.videoIds)
    return {"ok": True, "queued": len(body.videoIds[:6])}


@app.get("/api/health")
async def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "brand": "Verve",
        "engine": "fastapi+ytmusicapi+yt-dlp",
        "auth": "jwt+mobile-otp+supabase-ready",
    }


# ---------------- Authentication (Username/Password + Mobile OTP + Supabase JWT) ----------------

class RegisterBody(BaseModel):
    username: str
    password: str
    displayName: Optional[str] = None


class LoginBody(BaseModel):
    username: str
    password: str


class OtpSendBody(BaseModel):
    phone: str


class OtpVerifyBody(BaseModel):
    phone: str
    code: str
    displayName: Optional[str] = None


@app.post("/api/auth/register")
def register_user(body: RegisterBody) -> Dict[str, Any]:
    uname = body.username.strip()
    if len(uname) < 3 or len(body.password) < 4:
        raise HTTPException(status_code=400, detail="Username (3+ chars) and password (4+ chars) required")
    if db.get_user_by_username(uname):
        raise HTTPException(status_code=409, detail="Username already exists")

    pw_hash = auth.hash_password(body.password)
    user = db.create_user(username=uname, password_hash=pw_hash, display_name=body.displayName or uname, provider="local")
    token = auth.create_access_token(user["id"], uname, "local")
    return {"access_token": token, "token_type": "bearer", "user": user}


@app.post("/api/auth/login")
def login_user(body: LoginBody) -> Dict[str, Any]:
    user = db.get_user_by_username(body.username)
    if not user or not user.get("password_hash") or not auth.verify_password(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid username or password")
    token = auth.create_access_token(user["id"], user["username"] or user["id"], user.get("provider", "local"))
    safe_user = {
        "id": user["id"],
        "username": user.get("username"),
        "phone": user.get("phone"),
        "display_name": user.get("display_name"),
        "provider": user.get("provider", "local"),
    }
    return {"access_token": token, "token_type": "bearer", "user": safe_user}


@app.post("/api/auth/otp/send")
def send_mobile_otp(_body: OtpSendBody) -> Dict[str, Any]:
    raise HTTPException(status_code=410, detail="Mobile OTP is disabled. Sign in with Email & Password or Email Code.")


@app.post("/api/auth/otp/verify")
def verify_mobile_otp(_body: OtpVerifyBody) -> Dict[str, Any]:
    raise HTTPException(status_code=410, detail="Mobile OTP is disabled. Sign in with Email & Password or Email Code.")


@app.get("/api/auth/me")
def current_me(request: Request) -> Dict[str, Any]:
    uid = auth.get_current_user_id(request)
    if uid == "guest":
        return {"user": None}
    user = db.get_user_by_id(uid)
    if not user:
        return {"user": {"id": uid, "display_name": "Supabase User", "provider": "supabase"}}
    return {
        "user": {
            "id": user["id"],
            "username": user.get("username"),
            "phone": user.get("phone"),
            "display_name": user.get("display_name"),
            "provider": user.get("provider"),
        }
    }


# ---------------- Music Catalog & Streaming ----------------

@app.get("/api/home")
async def home_feeds() -> Dict[str, Any]:
    return await music_service.get_home_feeds()


@app.get("/api/search")
async def search(q: str) -> Dict[str, Any]:
    if not q.strip():
        return {"tracks": [], "albums": [], "artists": [], "playlists": []}
    return await music_service.search_all(q.strip())


@app.get("/api/album/{browse_id}")
async def album_detail(browse_id: str) -> Dict[str, Any]:
    res = await music_service.get_album_detail(browse_id)
    if not res:
        raise HTTPException(status_code=404, detail="Album not found")
    return res


@app.get("/api/artist/{channel_id}")
async def artist_detail(channel_id: str) -> Dict[str, Any]:
    res = await music_service.get_artist_detail(channel_id)
    if not res:
        raise HTTPException(status_code=404, detail="Artist not found")
    return res


@app.get("/api/playlist/{playlist_id}")
async def playlist_detail(playlist_id: str) -> Dict[str, Any]:
    res = await music_service.get_playlist_detail(playlist_id)
    if not res:
        raise HTTPException(status_code=404, detail="Playlist not found")
    return res


@app.get("/api/lyrics/{video_id}")
async def track_lyrics(video_id: str, title: str = "", artist: str = "") -> Dict[str, Any]:
    lines = await music_service.get_lyrics(video_id, title=title, artist=artist)
    return {"lines": lines}


@app.get("/api/stream/{video_id}")
async def stream_audio(video_id: str, request: Request, title: str = "", artist: str = ""):
    info = await music_service.resolve_stream_info(video_id, title=title, artist=artist)
    if not info:
        err = music_service.get_last_stream_error(video_id)
        raise HTTPException(status_code=404, detail=f"Audio stream unavailable: {err}" if err else "Audio stream unavailable")

    range_header = request.headers.get("range")
    req_headers: Dict[str, str] = {
        "User-Agent": info["headers"].get("User-Agent", "Mozilla/5.0"),
    }
    if range_header:
        req_headers["Range"] = range_header

    upstream_req = stream_client.build_request("GET", info["url"], headers=req_headers)
    upstream_resp = await stream_client.send(upstream_req, stream=True)

    if upstream_resp.status_code in (403, 410):
        await upstream_resp.aclose()
        info = await music_service.resolve_stream_info(video_id, force_refresh=True)
        if not info:
            raise HTTPException(status_code=502, detail="Failed to refresh audio stream")
        upstream_req = stream_client.build_request("GET", info["url"], headers=req_headers)
        upstream_resp = await stream_client.send(upstream_req, stream=True)

    if upstream_resp.status_code >= 400:
        await upstream_resp.aclose()
        raise HTTPException(status_code=502, detail=f"Upstream audio error {upstream_resp.status_code}")

    resp_headers: Dict[str, str] = {
        "Accept-Ranges": "bytes",
        "Cache-Control": "public, max-age=3600",
    }
    for h in ("content-type", "content-length", "content-range"):
        val = upstream_resp.headers.get(h)
        if val:
            resp_headers[h.title()] = val
    if "Content-Type" not in resp_headers:
        resp_headers["Content-Type"] = "audio/mp4" if info["ext"] == "m4a" else "audio/webm"

    async def body_iterator():
        try:
            async for chunk in upstream_resp.aiter_bytes(chunk_size=131072):
                yield chunk
        finally:
            await upstream_resp.aclose()

    return StreamingResponse(
        body_iterator(),
        status_code=upstream_resp.status_code,
        headers=resp_headers,
        media_type=resp_headers["Content-Type"],
    )


# ---------------- User-Scoped Library & Playlists ----------------

class ToggleEntityBody(BaseModel):
    payload: Optional[Dict[str, Any]] = None


class PlaylistCreateBody(BaseModel):
    name: str = ""
    description: str = ""
    accentColor: str = "#10b981"
    imageUrl: str = ""


class PlaylistUpdateBody(BaseModel):
    name: str
    description: str = ""


class PlaylistTrackBody(BaseModel):
    trackId: str
    payload: Optional[Dict[str, Any]] = None


class RecentSearchBody(BaseModel):
    query: str


@app.get("/api/library")
def get_library(request: Request) -> Dict[str, Any]:
    uid = auth.get_current_user_id(request)
    return db.get_library_state(uid)


@app.post("/api/library/likes/{track_id}")
def toggle_like(track_id: str, request: Request, body: ToggleEntityBody = ToggleEntityBody()) -> Dict[str, bool]:
    uid = auth.get_current_user_id(request)
    liked = db.toggle_like(uid, track_id, body.payload)
    return {"liked": liked}


@app.post("/api/library/albums/{album_id}")
def toggle_album(album_id: str, request: Request, body: ToggleEntityBody = ToggleEntityBody()) -> Dict[str, bool]:
    uid = auth.get_current_user_id(request)
    saved = db.toggle_save_album(uid, album_id, body.payload)
    return {"saved": saved}


@app.post("/api/library/artists/{artist_id}")
def toggle_artist(artist_id: str, request: Request, body: ToggleEntityBody = ToggleEntityBody()) -> Dict[str, bool]:
    uid = auth.get_current_user_id(request)
    followed = db.toggle_follow_artist(uid, artist_id, body.payload)
    return {"followed": followed}


@app.post("/api/playlists")
def create_playlist(body: PlaylistCreateBody, request: Request) -> Dict[str, Any]:
    uid = auth.get_current_user_id(request)
    pl_id = f"pl-user-{uuid.uuid4().hex[:10]}"
    name = body.name.strip() or "My Playlist"
    return db.create_user_playlist(uid, pl_id, name, body.description, body.accentColor, body.imageUrl)


@app.put("/api/playlists/{playlist_id}")
def update_playlist(playlist_id: str, body: PlaylistUpdateBody, request: Request) -> Dict[str, bool]:
    uid = auth.get_current_user_id(request)
    db.update_user_playlist(uid, playlist_id, body.name, body.description)
    return {"ok": True}


@app.delete("/api/playlists/{playlist_id}")
def delete_playlist(playlist_id: str, request: Request) -> Dict[str, bool]:
    uid = auth.get_current_user_id(request)
    db.delete_user_playlist(uid, playlist_id)
    return {"ok": True}


@app.post("/api/playlists/{playlist_id}/tracks")
def add_playlist_track(playlist_id: str, body: PlaylistTrackBody, request: Request) -> Dict[str, Any]:
    uid = auth.get_current_user_id(request)
    ids = db.mutate_playlist_track(uid, playlist_id, body.trackId, add=True, track_payload=body.payload)
    return {"trackIds": ids}


@app.delete("/api/playlists/{playlist_id}/tracks/{track_id}")
def remove_playlist_track(playlist_id: str, track_id: str, request: Request) -> Dict[str, Any]:
    uid = auth.get_current_user_id(request)
    ids = db.mutate_playlist_track(uid, playlist_id, track_id, add=False)
    return {"trackIds": ids}


@app.post("/api/library/recent-searches")
def save_recent_search(body: RecentSearchBody, request: Request) -> Dict[str, bool]:
    uid = auth.get_current_user_id(request)
    if body.query.strip():
        db.add_recent_search(uid, body.query.strip())
    return {"ok": True}


@app.delete("/api/library/recent-searches")
def clear_recent(request: Request) -> Dict[str, bool]:
    uid = auth.get_current_user_id(request)
    db.clear_recent_searches(uid)
    return {"ok": True}
