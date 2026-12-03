"""Hybrid RAG memory engine combining exact SQL timeline recall and local semantic vectors."""

import hashlib
import math
import re
import time
from typing import Any, Dict, List, Optional

from app import db

VECTOR_DIM = 128
_TOKEN_RE = re.compile(r"[a-z0-9]+")


def compute_embedding(text: str, dim: int = VECTOR_DIM) -> List[float]:
    """Compute a normalized dense feature vector from words and character trigrams."""
    cleaned = (text or "").lower().strip()
    if not cleaned:
        return [0.0] * dim

    vec = [0.0] * dim
    tokens = _TOKEN_RE.findall(cleaned)
    features: List[tuple[str, float]] = [(f"w:{tok}", 1.5) for tok in tokens]
    compact = " ".join(tokens)
    for i in range(max(0, len(compact) - 2)):
        features.append((f"g:{compact[i:i+3]}", 0.6))

    for feat, weight in features:
        digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
        bucket = int.from_bytes(digest[:4], "little") % dim
        sign = 1.0 if (digest[4] & 1) == 0 else -1.0
        vec[bucket] += sign * weight

    norm = math.sqrt(sum(v * v for v in vec))
    if norm <= 1e-12:
        return [0.0] * dim
    return [round(v / norm, 6) for v in vec]


def cosine_similarity(a: List[float], b: List[float]) -> float:
    """Return cosine similarity between two equal-length dense vectors."""
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na <= 1e-12 or nb <= 1e-12:
        return 0.0
    return max(-1.0, min(1.0, dot / (na * nb)))


def index_track_vector(track: Dict[str, Any]) -> None:
    """Embed unique track metadata once and persist into shared track_vectors storage."""
    track_id = str(track.get("track_id") or track.get("id") or "").strip()
    title = str(track.get("title") or track.get("name") or "").strip()
    if not track_id or not title:
        return

    artists_val = track.get("artists")
    if isinstance(artists_val, list):
        artist_str = ", ".join(
            str(a.get("name") if isinstance(a, dict) else a) for a in artists_val if a
        )
    else:
        artist_str = str(artists_val or "").strip()

    album_str = str(track.get("album") or track.get("albumName") or "").strip()
    genre_str = str(track.get("genre") or "").strip()
    meta_text = " | ".join(part for part in (title, artist_str, album_str, genre_str) if part)
    emb = compute_embedding(meta_text)
    db.upsert_track_vector(track_id, title, artist_str, meta_text, emb, track)


def parse_time_window_seconds(query: str) -> Optional[int]:
    """Translate casual time references into lookback seconds for SQL filtering."""
    q = (query or "").lower()
    if any(k in q for k in ("few seconds", "just now", "seconds back", "minute", "moments ago")):
        return 600
    if any(k in q for k in ("today", "earlier today", "few hours", "last hour")):
        return 86400
    if any(k in q for k in ("last night", "yesterday", "last day")):
        return 86400 * 2
    if any(k in q for k in ("few days", "this week", "past days", "recently")):
        return 86400 * 7
    if any(k in q for k in ("month", "months")):
        return 86400 * 30
    return None


def format_relative_time(played_at: Optional[int]) -> str:
    """Format an epoch timestamp into a simple user-facing relative time label."""
    if not played_at:
        return "recently"
    delta = max(0, int(time.time()) - int(played_at))
    if delta < 90:
        return "just seconds ago"
    if delta < 3600:
        return f"{delta // 60}m ago"
    if delta < 86400:
        return f"{delta // 3600}h ago"
    days = delta // 86400
    return "yesterday" if days == 1 else f"{days}d ago"


def hybrid_history_recall(
    user_id: str,
    query: str,
    limit: int = 10,
    since_seconds: Optional[int] = None,
) -> List[Dict[str, Any]]:
    """Run SQL exact/prefix recall + semantic cosine similarity over indexed track vectors."""
    q_clean = (query or "").strip()
    window = since_seconds if since_seconds is not None else parse_time_window_seconds(q_clean)
    skipped_ids = db.get_skipped_track_ids(user_id)

    # 1. Exact SQL retrieval (handles 3-letter prefixes + time windows cleanly)
    sql_rows = db.get_listening_history(
        user_id=user_id,
        since_seconds=window,
        prefix=q_clean if len(q_clean) <= 18 and " " not in q_clean else "",
        include_skipped=False,
        limit=max(20, limit * 2),
    )
    # If strict prefix matched nothing in time-filtered mode, broaden to user's full recent timeline
    if not sql_rows:
        sql_rows = db.get_listening_history(user_id=user_id, since_seconds=window, include_skipped=False, limit=30)

    # 2. Vector similarity lookup across shared track_vectors
    query_vec = compute_embedding(q_clean) if q_clean else []
    vector_rows = db.get_all_track_vectors(limit=400)
    vec_scores: Dict[str, float] = {}
    vec_payloads: Dict[str, Dict[str, Any]] = {}
    for vr in vector_rows:
        tid = str(vr.get("track_id") or "")
        if not tid or tid in skipped_ids:
            continue
        sim = cosine_similarity(query_vec, vr.get("embedding") or []) if query_vec else 0.0
        vec_scores[tid] = sim
        vec_payloads[tid] = vr

    now = int(time.time())
    merged: Dict[str, Dict[str, Any]] = {}
    q_low = q_clean.lower()

    for idx, row in enumerate(sql_rows):
        tid = str(row["track_id"])
        if tid in skipped_ids:
            continue
        recency_boost = max(0.2, 1.0 - (now - int(row.get("played_at") or now)) / (86400.0 * 7))
        prefix_boost = 0.55 if (q_low and str(row.get("title", "")).lower().startswith(q_low)) else 0.0
        substr_boost = 0.35 if (q_low and q_low in f"{row.get('title', '')} {row.get('artists', '')}".lower()) else 0.0
        sem_score = max(0.0, vec_scores.get(tid, 0.0))
        score = round(0.45 * recency_boost + 0.35 * sem_score + prefix_boost + substr_boost - (idx * 0.01), 4)
        merged[tid] = {
            "id": tid,
            "name": row.get("title") or "Unknown Track",
            "artists": [{"id": f"hist-{i}", "name": a.strip(), "uri": ""} for i, a in enumerate((row.get("artists") or "Artist").split(",")) if a.strip()],
            "albumName": row.get("album") or "",
            "images": [{"url": row.get("image_url") or ""}] if row.get("image_url") else [],
            "accentColor": row.get("accent_color") or "#10b981",
            "duration_ms": int(row.get("duration_ms") or 180000),
            "played_at": row.get("played_at"),
            "played_label": format_relative_time(row.get("played_at")),
            "source_agent": "History Search",
            "match_score": score,
            "reason": f"Played {format_relative_time(row.get('played_at'))}",
        }

    # Include semantic matches from indexed user library / vector catalog even if not recently played in SQL
    for tid, vr in vec_payloads.items():
        if tid in merged or tid in skipped_ids:
            continue
        sim = vec_scores.get(tid, 0.0)
        if sim < 0.16 and not (q_low and q_low in (vr.get("metadata_text") or "").lower()):
            continue
        p = vr.get("payload") or {}
        merged[tid] = {
            "id": tid,
            "name": p.get("name") or vr.get("title") or "Unknown Track",
            "artists": p.get("artists") if isinstance(p.get("artists"), list) else [{"id": "vec-0", "name": vr.get("artists") or "Artist", "uri": ""}],
            "albumName": p.get("albumName") or p.get("album") or "",
            "images": p.get("images") or ([{"url": p.get("image_url")}] if p.get("image_url") else []),
            "accentColor": p.get("accentColor") or "#10b981",
            "duration_ms": int(p.get("duration_ms") or 180000),
            "source_agent": "History Search",
            "match_score": round(0.65 * max(0.0, sim), 4),
            "reason": "Matches your vibe",
        }

    ranked = sorted(merged.values(), key=lambda x: x.get("match_score", 0.0), reverse=True)
    return ranked[:limit]
