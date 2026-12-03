"""LangGraph + LangSmith multi-agent orchestrator for Verve Music AI Prototype.

Named agents:
1. History Search    - Hybrid SQL + vector retrieval over user playback history & playlists
2. New Released One  - Live catalog & fresh-release discovery via Verve music_service
3. Playlist Builder  - Skip filtering, zero-hallucination ID grounding & queue synthesis
"""

import asyncio
import json
import operator
import os
import random
import time
from typing import Annotated, Any, Dict, List, Optional, TypedDict

from langchain_google_genai import ChatGoogleGenerativeAI
from langgraph.graph import END, START, StateGraph
from langsmith import traceable

from app import db
from app.agents import rag_memory
from app.services import music_service

if os.getenv("LANGSMITH_API_KEY") and not os.getenv("LANGSMITH_TRACING"):
    os.environ["LANGSMITH_TRACING"] = "true"
if not os.getenv("LANGSMITH_PROJECT"):
    os.environ["LANGSMITH_PROJECT"] = "verve-ai-agents"


def _get_gemini_key() -> str:
    return (os.getenv("GOOGLE_API_KEY") or os.getenv("GEMINI_API_KEY") or "").strip()


def langsmith_enabled() -> bool:
    return bool(os.getenv("LANGSMITH_API_KEY", "").strip())


def _normalize_track_card(raw: Dict[str, Any], source_agent: str, reason: str) -> Dict[str, Any]:
    """Normalize any raw/partial track dict into a playable Verve TrackObject-compatible card."""
    tid = str(raw.get("id") or raw.get("videoId") or raw.get("track_id") or "").strip()
    name = str(raw.get("name") or raw.get("title") or "Unknown Track").strip()
    artists_raw = raw.get("artists")
    if isinstance(artists_raw, list) and artists_raw:
        artists = [
            {
                "id": str(a.get("id") or f"art-{i}") if isinstance(a, dict) else f"art-{i}",
                "name": str(a.get("name") if isinstance(a, dict) else a),
                "uri": str(a.get("uri") or "") if isinstance(a, dict) else "",
            }
            for i, a in enumerate(artists_raw)
            if a
        ]
    else:
        artists = [{"id": "art-0", "name": str(artists_raw or "Artist"), "uri": ""}]

    images = raw.get("images")
    if not isinstance(images, list) or not images:
        thumb = str(raw.get("image_url") or "")
        images = [{"url": thumb, "width": 500, "height": 500}] if thumb else []

    accent = str(raw.get("accentColor") or raw.get("accent_color") or music_service.pick_accent(tid or name))
    return {
        "id": tid,
        "name": name,
        "uri": str(raw.get("uri") or f"spotify:track:{tid}"),
        "albumId": str(raw.get("albumId") or f"alb-{tid}"),
        "albumName": str(raw.get("albumName") or raw.get("album") or name),
        "artists": artists,
        "duration_ms": int(raw.get("duration_ms") or 180000),
        "explicit": bool(raw.get("explicit", False)),
        "track_number": int(raw.get("track_number") or 1),
        "playCount": int(raw.get("playCount") or 500000),
        "images": images,
        "accentColor": accent,
        "releaseDate": raw.get("releaseDate"),
        "genre": raw.get("genre"),
        "source": raw.get("source") or "youtube",
        "synth": raw.get("synth") or {"bpm": 108, "rootMidi": 60, "chords": [[60, 64, 67]], "style": "lofi"},
        "lyrics": raw.get("lyrics") or [],
        "source_agent": source_agent,
        "reason": reason,
    }


def _dedupe_list_replace(_old: List[Dict[str, Any]], new: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    return new


class VerveAgentState(TypedDict):
    user_id: str
    query: str
    agent_mode: str
    liked_tracks: List[Dict[str, Any]]
    retry_count: int
    route_targets: List[str]
    history_candidates: Annotated[List[Dict[str, Any]], _dedupe_list_replace]
    new_release_candidates: Annotated[List[Dict[str, Any]], _dedupe_list_replace]
    final_tracks: List[Dict[str, Any]]
    assistant_reply: str
    grounding_ok: bool
    engine_mode: str
    trace_steps: Annotated[List[Dict[str, Any]], operator.add]


@traceable(name="Router", run_type="chain")
def router_node(state: VerveAgentState) -> Dict[str, Any]:
    t0 = time.perf_counter()
    mode = (state.get("agent_mode") or "auto").lower().strip()
    q = (state.get("query") or "").lower()

    if mode == "history_only":
        targets = ["history_search"]
    elif mode == "new_releases_only":
        targets = ["new_released_one"]
    elif state.get("retry_count", 0) > 0:
        targets = ["new_released_one"]
    else:
        wants_history = any(
            k in q
            for k in (
                "last",
                "yesterday",
                "today",
                "seconds",
                "ago",
                "history",
                "recent",
                "played",
                "my playlist",
                "like i",
                "liked",
                "favorite",
                "favourite",
                "saved",
                "my vibe",
                "surprise",
            )
        )
        wants_new = any(
            k in q
            for k in (
                "new",
                "latest",
                "release",
                "released",
                "fresh",
                "trending",
                "2025",
                "2026",
                "drop",
                "discover",
                "suggest",
                "recommend",
            )
        )
        if wants_history and not wants_new:
            targets = ["history_search"]
        elif wants_new and not wants_history:
            targets = ["new_released_one"]
        else:
            targets = ["history_search", "new_released_one"]

    ms = int((time.perf_counter() - t0) * 1000)
    return {
        "route_targets": targets,
        "trace_steps": [
            {
                "agent": "Router",
                "status": "ok",
                "duration_ms": ms,
                "candidate_count": len(targets),
                "detail": f"Dispatched to {', '.join(targets)}",
            }
        ],
    }


def _fanout_targets(state: VerveAgentState) -> List[str]:
    return state.get("route_targets") or ["history_search", "new_released_one"]


@traceable(name="History Search", run_type="retriever")
def history_search_node(state: VerveAgentState) -> Dict[str, Any]:
    t0 = time.perf_counter()
    uid = state["user_id"]
    query = state["query"]
    q_low = query.lower()

    wants_liked = any(k in q_low for k in ("liked", "like ", "favorite", "favourite", "saved"))
    wants_surprise = any(k in q_low for k in ("surprise", "shuffle", "mix", "random"))

    hits = rag_memory.hybrid_history_recall(user_id=uid, query=query, limit=14)
    seen = {h["id"] for h in hits}
    skipped = db.get_skipped_track_ids(uid)

    # Always pull saved Liked Songs + hydrated library when asked for liked/surprise/mix, or while history warms up
    liked_items: List[Dict[str, Any]] = []
    if wants_liked or wants_surprise or len(hits) < 6:
        lib = db.get_library_state(uid)
        liked_id_list: List[str] = list(lib.get("likedTrackIds") or [])
        liked_id_set = set(liked_id_list)
        hydrated_by_id: Dict[str, Dict[str, Any]] = {
            str(trk.get("id") or ""): trk
            for trk in (lib.get("hydratedTracks") or [])
            if isinstance(trk, dict) and trk.get("id")
        }
        client_by_id: Dict[str, Dict[str, Any]] = {
            str(trk.get("id") or ""): trk
            for trk in (state.get("liked_tracks") or [])
            if isinstance(trk, dict) and trk.get("id")
        }

        # Resolve any SQL-liked track IDs from hydrated library, vector catalog, or client metadata
        vec_payload_by_id: Dict[str, Dict[str, Any]] = {}
        if liked_id_set or client_by_id:
            for vr in db.get_all_track_vectors(limit=400):
                tid = str(vr.get("track_id") or "")
                if tid and isinstance(vr.get("payload"), dict):
                    vec_payload_by_id[tid] = vr["payload"]

        ordered_liked_ids = list(dict.fromkeys(liked_id_list + list(client_by_id.keys())))
        for tid in ordered_liked_ids:
            if not tid or tid in skipped:
                continue
            raw_trk = (
                hydrated_by_id.get(tid)
                or db.get_entity("track", tid)
                or vec_payload_by_id.get(tid)
                or client_by_id.get(tid)
            )
            if not raw_trk:
                continue
            rag_memory.index_track_vector(raw_trk)
            liked_items.append(
                _normalize_track_card(raw_trk, "History Search", "From your Liked Songs")
            )

        # Also pull remaining hydrated playlist/library tracks if total candidates remain low
        for trk in lib.get("hydratedTracks") or []:
            tid = str(trk.get("id") or "")
            if not tid or tid in seen or tid in skipped or tid in liked_id_set:
                continue
            rag_memory.index_track_vector(trk)
            hits.append(_normalize_track_card(trk, "History Search", "From your saved library"))
            seen.add(tid)
            if len(hits) >= 12:
                break

    if wants_liked and liked_items:
        liked_ids = {t["id"] for t in liked_items}
        other_hits = [h for h in hits if h["id"] not in liked_ids]
        combined = liked_items + other_hits
    else:
        combined_map: Dict[str, Dict[str, Any]] = {}
        for h in hits:
            combined_map[h["id"]] = h
        for lt in liked_items:
            combined_map.setdefault(lt["id"], lt)
        combined = list(combined_map.values())

    if wants_surprise and len(combined) > 1:
        if wants_liked and liked_items:
            liked_ids = {t["id"] for t in liked_items}
            top_liked = [t for t in combined if t["id"] in liked_ids]
            rest = [t for t in combined if t["id"] not in liked_ids]
            random.shuffle(top_liked)
            random.shuffle(rest)
            combined = top_liked + rest
        else:
            random.shuffle(combined)

    normalized = [
        _normalize_track_card(h, "History Search", str(h.get("reason") or "From listening history"))
        for h in combined[:12]
    ]
    ms = int((time.perf_counter() - t0) * 1000)
    return {
        "history_candidates": normalized,
        "trace_steps": [
            {
                "agent": "History Search",
                "status": "ok",
                "duration_ms": ms,
                "candidate_count": len(normalized),
                "detail": f"Hybrid SQL + vector recall found {len(normalized)} tracks (liked={len(liked_items)})",
            }
        ],
    }


def _extract_catalog_search_terms(raw_query: str) -> str:
    """Strip conversational phrasing so New Released One queries live catalogs accurately."""
    stop_words = {
        "what", "did", "i", "listen", "to", "played", "play", "suggest", "recommend",
        "songs", "song", "music", "tracks", "track", "based", "on", "my", "recent",
        "history", "playlist", "playlists", "mixed", "mix", "with", "new", "drops",
        "drop", "release", "releases", "released", "latest", "fresh", "from", "the",
        "and", "or", "for", "me", "some", "good", "please", "yesterday", "today", "last",
        "night", "days", "seconds", "ago", "back", "in", "can", "you", "just", "give",
        "surprise", "liked", "favorite", "favorites", "favourite", "saved", "of", "a",
        "if", "suppose",
    }
    words = [w.strip(".,?!\"'") for w in (raw_query or "").split()]
    kept = [w for w in words if w and w.lower() not in stop_words]
    if kept:
        return f"{' '.join(kept[:5])} latest songs"
    return "latest trending songs 2026"


@traceable(name="New Released One", run_type="tool")
async def new_released_one_node(state: VerveAgentState) -> Dict[str, Any]:
    t0 = time.perf_counter()
    query = (state.get("query") or "").strip()
    uid = state["user_id"]
    skipped = db.get_skipped_track_ids(uid)
    retry = state.get("retry_count", 0)

    candidates: List[Dict[str, Any]] = []
    seen: set[str] = set()

    # Fetch live latest feeds and targeted catalog search concurrently when release discovery is needed
    is_release_ask = any(w in query.lower() for w in ("new", "latest", "release", "fresh", "trending", "drop")) or retry > 0
    search_terms = _extract_catalog_search_terms(query) if retry == 0 else "trending hits latest songs"

    if is_release_ask:
        feeds_res, search_res = await asyncio.gather(
            music_service.get_home_feeds(),
            music_service.search_all(search_terms),
            return_exceptions=True,
        )
    else:
        feeds_res = None
        try:
            search_res = await music_service.search_all(search_terms)
        except Exception as exc:
            search_res = exc

    if isinstance(feeds_res, dict):
        for bucket_name, tracks in (
            ("Latest Telugu", feeds_res.get("teluguLatest") or []),
            ("Latest Hindi", feeds_res.get("hindiLatest") or []),
            ("Latest Tamil", feeds_res.get("tamilLatest") or []),
            ("Global Trending", feeds_res.get("globalHits") or feeds_res.get("globalTop") or []),
        ):
            for raw in tracks:
                tid = str(raw.get("id") or "")
                if not tid or tid in seen or tid in skipped:
                    continue
                seen.add(tid)
                rag_memory.index_track_vector(raw)
                candidates.append(_normalize_track_card(raw, "New Released One", f"{bucket_name} release"))

    if isinstance(search_res, dict):
        for raw in search_res.get("tracks") or []:
            tid = str(raw.get("id") or "")
            if not tid or tid in seen or tid in skipped:
                continue
            seen.add(tid)
            rag_memory.index_track_vector(raw)
            candidates.append(_normalize_track_card(raw, "New Released One", "Trending hit for you"))

    ms = int((time.perf_counter() - t0) * 1000)
    return {
        "new_release_candidates": candidates[:14],
        "trace_steps": [
            {
                "agent": "New Released One",
                "status": "ok" if candidates else "empty",
                "duration_ms": ms,
                "candidate_count": len(candidates[:14]),
                "detail": f"Fetched {len(candidates[:14])} verified playable tracks",
            }
        ],
    }


def _deterministic_playlist_summary(query: str, tracks: List[Dict[str, Any]], skipped_count: int) -> str:
    if not tracks:
        return "Nothing queued yet—play or like a few songs, or ask for chill nights, Telugu hits, or fresh releases."
    hist_cnt = sum(1 for t in tracks if t.get("source_agent") == "History Search")
    liked_cnt = sum(1 for t in tracks if "liked" in str(t.get("reason") or "").lower())
    new_cnt = sum(1 for t in tracks if t.get("source_agent") == "New Released One")
    if liked_cnt and new_cnt:
        msg = f"Built a {len(tracks)}-song mix blending your Liked Songs with fresh picks for \"{query}\"."
    elif liked_cnt:
        msg = f"Put together {len(tracks)} songs from your Liked Songs and recent favorites—press play whenever you're ready."
    elif hist_cnt and new_cnt:
        msg = f"Queued {len(tracks)} songs for \"{query}\"—blending your recent favorites with fresh releases."
    elif hist_cnt:
        msg = f"Brought back {len(tracks)} songs matching \"{query}\" from what you played earlier."
    else:
        msg = f"Turned up {len(tracks)} fresh picks for \"{query}\"—ready to press play."
    if skipped_count:
        msg += f" ({skipped_count} skipped song(s) left out.)"
    return msg


@traceable(name="Playlist Builder", run_type="chain")
async def playlist_builder_node(state: VerveAgentState) -> Dict[str, Any]:
    t0 = time.perf_counter()
    uid = state["user_id"]
    query = state["query"]
    skipped = db.get_skipped_track_ids(uid)

    merged_pool: List[Dict[str, Any]] = []
    verified_by_id: Dict[str, Dict[str, Any]] = {}

    for src in (state.get("history_candidates") or []) + (state.get("new_release_candidates") or []):
        tid = str(src.get("id") or "")
        if not tid or tid in skipped or tid in verified_by_id:
            continue
        verified_by_id[tid] = src
        merged_pool.append(src)

    # Interleave History Search & New Released One for balanced diversity in mixed mode
    hist_items = [t for t in merged_pool if t.get("source_agent") == "History Search"]
    new_items = [t for t in merged_pool if t.get("source_agent") == "New Released One"]
    interleaved: List[Dict[str, Any]] = []
    for i in range(max(len(hist_items), len(new_items))):
        if i < len(hist_items):
            interleaved.append(hist_items[i])
        if i < len(new_items):
            interleaved.append(new_items[i])

    final_tracks: List[Dict[str, Any]] = interleaved[:10]
    assistant_reply = _deterministic_playlist_summary(query, final_tracks, len(skipped))
    engine_mode = "local-hybrid-rag + langgraph"

    gemini_key = _get_gemini_key()
    if gemini_key and interleaved:
        try:
            llm = ChatGoogleGenerativeAI(
                model="gemini-2.5-flash",
                google_api_key=gemini_key,
                temperature=0.25,
                timeout=12,
            )
            catalog_json = [
                {
                    "id": t["id"],
                    "title": t["name"],
                    "artist": ", ".join(a["name"] for a in t.get("artists", [])),
                    "agent": t.get("source_agent"),
                    "note": t.get("reason"),
                }
                for t in interleaved[:18]
            ]
            prompt = (
                "You are Verve AI DJ (Playlist Builder). Strictly select UP TO 8 tracks ONLY from the provided JSON list.\n"
                "NEVER invent, modify, or guess any track id. Return ONLY valid JSON with keys: "
                "\"reply\" (1-2 crisp sentences in simple English) and \"selected_ids\" (array of exact id strings).\n\n"
                f"User Request: {query}\n\nVerified Candidates:\n{json.dumps(catalog_json, ensure_ascii=False)}"
            )
            ai_msg = await llm.ainvoke(prompt)
            raw_text = str(ai_msg.content or "").strip()
            if raw_text.startswith("```"):
                raw_text = raw_text.strip("`").lstrip("json").strip()
            parsed = json.loads(raw_text)
            picked = []
            for raw_id in parsed.get("selected_ids") or []:
                clean_id = str(raw_id)
                if clean_id in verified_by_id and clean_id not in {p["id"] for p in picked}:
                    picked.append(verified_by_id[clean_id])
            if picked:
                final_tracks = picked
            if isinstance(parsed.get("reply"), str) and parsed["reply"].strip():
                assistant_reply = parsed["reply"].strip()
            engine_mode = "gemini-2.5-flash + langgraph"
        except Exception as exc:
            assistant_reply = f"{assistant_reply} (Fallback scorer active: {str(exc)[:60]})"

    grounding_ok = bool(final_tracks) and all(t["id"] in verified_by_id for t in final_tracks)
    ms = int((time.perf_counter() - t0) * 1000)

    return {
        "final_tracks": final_tracks,
        "assistant_reply": assistant_reply,
        "grounding_ok": grounding_ok,
        "engine_mode": engine_mode,
        "retry_count": state.get("retry_count", 0) + (0 if grounding_ok else 1),
        "trace_steps": [
            {
                "agent": "Playlist Builder",
                "status": "grounded" if grounding_ok else "empty-retry",
                "duration_ms": ms,
                "candidate_count": len(final_tracks),
                "detail": (
                    f"Verified {len(final_tracks)} tracks against candidate IDs (skipped={len(skipped)})"
                    if grounding_ok
                    else "No candidates survived grounding gate; triggering retry"
                ),
            }
        ],
    }


def _after_playlist_builder(state: VerveAgentState) -> str:
    if not state.get("grounding_ok") and state.get("retry_count", 0) <= 1 and not state.get("final_tracks"):
        return "retry_router"
    return "done"


def build_verve_graph():
    """Compile the 3-agent LangGraph workflow (Router -> History Search / New Released One -> Playlist Builder)."""
    graph = StateGraph(VerveAgentState)
    graph.add_node("router", router_node)
    graph.add_node("history_search", history_search_node)
    graph.add_node("new_released_one", new_released_one_node)
    graph.add_node("playlist_builder", playlist_builder_node)

    graph.add_edge(START, "router")
    graph.add_conditional_edges(
        "router",
        _fanout_targets,
        {"history_search": "history_search", "new_released_one": "new_released_one"},
    )
    graph.add_edge("history_search", "playlist_builder")
    graph.add_edge("new_released_one", "playlist_builder")
    graph.add_conditional_edges(
        "playlist_builder",
        _after_playlist_builder,
        {"retry_router": "router", "done": END},
    )
    return graph.compile()


verve_agent_app = build_verve_graph()


@traceable(name="Verve AI Workflow", run_type="chain")
async def run_verve_agents(
    user_id: str,
    query: str,
    agent_mode: str = "auto",
    liked_tracks: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """Execute the compiled LangGraph prototype and return tracks, reply, and execution traces."""
    initial_state: VerveAgentState = {
        "user_id": user_id or "guest",
        "query": query.strip() or "Suggest songs based on my taste and new releases",
        "agent_mode": agent_mode,
        "liked_tracks": liked_tracks or [],
        "retry_count": 0,
        "route_targets": [],
        "history_candidates": [],
        "new_release_candidates": [],
        "final_tracks": [],
        "assistant_reply": "",
        "grounding_ok": False,
        "engine_mode": "local-hybrid-rag + langgraph",
        "trace_steps": [],
    }
    final_state = await verve_agent_app.ainvoke(
        initial_state,
        config={"run_name": "Verve-MultiAgent-Chat", "tags": ["verve-prototype", agent_mode]},
    )
    return {
        "reply": final_state.get("assistant_reply") or "",
        "tracks": final_state.get("final_tracks") or [],
        "grounding_ok": bool(final_state.get("grounding_ok")),
        "engine_mode": final_state.get("engine_mode") or "local-hybrid-rag + langgraph",
        "langsmith_enabled": langsmith_enabled(),
        "langsmith_project": os.getenv("LANGSMITH_PROJECT", "verve-ai-agents"),
        "trace_steps": final_state.get("trace_steps") or [],
    }
