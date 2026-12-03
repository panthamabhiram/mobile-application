"""Production FastAPI routes for Verve AI Agents (LangGraph + LangSmith + Hybrid RAG)."""

import time
from collections import deque
from typing import Any, Deque, Dict, List, Literal, Tuple

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from app import auth, db
from app.agents import rag_memory, verve_graph

router = APIRouter(prefix="/api/ai", tags=["Verve AI Agents"])

# Production guardrails: sliding-window rate limiter & short TTL cache per user
_RATE_WINDOW_SEC = 60
_RATE_MAX_REQUESTS = 20
_CACHE_TTL_SEC = 120
_user_rate_buckets: Dict[str, Deque[float]] = {}
_ai_chat_cache: Dict[Tuple[str, str, str], Tuple[float, Dict[str, Any]]] = {}


def _enforce_rate_limit(user_id: str) -> None:
    now = time.time()
    bucket = _user_rate_buckets.setdefault(user_id, deque())
    while bucket and (now - bucket[0]) > _RATE_WINDOW_SEC:
        bucket.popleft()
    if len(bucket) >= _RATE_MAX_REQUESTS:
        raise HTTPException(
            status_code=429,
            detail="Too many AI DJ requests—please wait a few seconds before trying again.",
        )
    bucket.append(now)


def _invalidate_user_cache(user_id: str) -> None:
    stale_keys = [k for k in _ai_chat_cache if k[0] == user_id]
    for k in stale_keys:
        _ai_chat_cache.pop(k, None)


class PlaybackEventBody(BaseModel):
    trackId: str = Field(..., min_length=1, max_length=120)
    title: str = Field(..., min_length=1, max_length=500)
    artists: str = Field("", max_length=500)
    album: str = Field("", max_length=500)
    imageUrl: str = Field("", max_length=8000)
    accentColor: str = Field("#10b981", max_length=32)
    durationMs: int = 0
    msPlayed: int = 0
    skipped: bool = False
    genre: str = Field("", max_length=120)


class AIChatBody(BaseModel):
    query: str = Field(..., min_length=1, max_length=400)
    agentMode: Literal["auto", "history_only", "new_releases_only", "mixed"] = "auto"
    likedTracks: List[Dict[str, Any]] = Field(default_factory=list, max_length=25)


@router.get("/status")
def ai_status(request: Request) -> Dict[str, Any]:
    uid = auth.get_current_user_id(request)
    history = db.get_listening_history(uid, include_skipped=True, limit=100)
    vectors = db.get_all_track_vectors(limit=500)
    return {
        "prototype": False,
        "production": True,
        "framework": "langgraph+langsmith",
        "storage": db.storage_backend(),
        "agents": ["History Search", "New Released One", "Playlist Builder"],
        "gemini_configured": bool(verve_graph._get_gemini_key()),
        "langsmith_enabled": verve_graph.langsmith_enabled(),
        "langsmith_project": verve_graph.os.getenv("LANGSMITH_PROJECT", "verve-ai-agents"),
        "user_history_count": len(history),
        "vector_index_count": len(vectors),
    }


@router.post("/history/event")
def record_playback_event(body: PlaybackEventBody, request: Request) -> Dict[str, Any]:
    uid = auth.get_current_user_id(request)
    is_early_skip = bool(body.skipped or (body.msPlayed > 0 and body.durationMs >= 45000 and body.msPlayed < 15000))
    row_id = db.log_playback_event(
        user_id=uid,
        track_id=body.trackId,
        title=body.title,
        artists=body.artists,
        album=body.album,
        image_url=body.imageUrl,
        accent_color=body.accentColor,
        duration_ms=body.durationMs,
        ms_played=body.msPlayed,
        skipped=is_early_skip,
    )
    rag_memory.index_track_vector(
        {
            "id": body.trackId,
            "name": body.title,
            "artists": body.artists,
            "albumName": body.album,
            "images": [{"url": body.imageUrl}] if body.imageUrl else [],
            "accentColor": body.accentColor,
            "duration_ms": body.durationMs or 180000,
            "genre": body.genre,
        }
    )
    _invalidate_user_cache(uid)
    return {"ok": True, "id": row_id, "skipped": is_early_skip}


@router.get("/history/recall")
def recall_from_history(request: Request, q: str = "", limit: int = 8) -> Dict[str, Any]:
    uid = auth.get_current_user_id(request)
    clean_q = q.strip()[:120]
    items = rag_memory.hybrid_history_recall(user_id=uid, query=clean_q, limit=min(20, max(1, limit)))
    return {"query": clean_q, "tracks": items}


@router.post("/chat")
async def ai_chat(body: AIChatBody, request: Request) -> Dict[str, Any]:
    uid = auth.get_current_user_id(request)
    _enforce_rate_limit(uid)

    clean_query = " ".join(body.query.split())[:400]
    q_low = clean_query.lower()
    is_dynamic_mix = any(k in q_low for k in ("surprise", "shuffle", "random"))
    cache_key = (uid, body.agentMode, q_low)
    now = time.time()
    cached = None if is_dynamic_mix else _ai_chat_cache.get(cache_key)
    if cached and (now - cached[0]) < _CACHE_TTL_SEC:
        return {**cached[1], "cached": True}

    result = await verve_graph.run_verve_agents(
        user_id=uid,
        query=clean_query,
        agent_mode=body.agentMode,
        liked_tracks=body.likedTracks,
    )

    if not is_dynamic_mix:
        if len(_ai_chat_cache) > 200:
            _ai_chat_cache.clear()
        _ai_chat_cache[cache_key] = (now, result)
    return result
