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
from typing import Annotated, Any, Dict, List, Optional, Set, TypedDict

from langgraph.graph import END, START, StateGraph
from langsmith import traceable

from app import db
from app.agents import rag_memory
from app.services import gemini_utils, music_service

if os.getenv("LANGSMITH_API_KEY") and not os.getenv("LANGSMITH_TRACING"):
    os.environ["LANGSMITH_TRACING"] = "true"
if not os.getenv("LANGSMITH_PROJECT"):
    os.environ["LANGSMITH_PROJECT"] = "verve-ai-agents"


def _get_gemini_key() -> str:
    return gemini_utils.get_gemini_key()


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
        "previewUrl": str(raw.get("previewUrl") or f"/api/stream/{tid}"),
        "releaseDate": raw.get("releaseDate"),
        "genre": raw.get("genre"),
        "language": str(raw.get("language") or "").strip().lower(),
        "curatedPlaylist": str(raw.get("curatedPlaylist") or "").strip(),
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
    intent: str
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


def _classify_query_intent(raw_query: str, agent_mode: str) -> str:
    q = (raw_query or "").strip().lower()
    if agent_mode in ("history_only", "new_releases_only"):
        return "playlist"

    playlist_or_mood_cues = (
        "playlist", "queue", "play ", "make ", "create ", "build ", "give ", "suggest",
        "recommend", "discover", "mix", "vibe", "mood", "energetic", "energy", "upbeat",
        "uplifting", "chill", "lofi", "workout", "gym", "party", "cheer me up",
        "feel good", "latest", "trending", "fresh", "drops", "drop ", "surprise",
        "liked", "favorite", "favourite", "saved",
    )
    has_action_cue = any(cue in q for cue in playlist_or_mood_cues)

    history_analysis_cues = (
        "sad songs", "good songs", "sad or", "sad vs", "identify", "analyze", "analyse",
        "what did i listen", "what have i played", "what songs did i",
    )
    if any(k in q for k in ("recent", "history", "played", "plays")) and any(k in q for k in history_analysis_cues) and not any(
        k in q for k in ("make", "create", "build", "playlist", "give", "suggest", "recommend")
    ):
        return "qa_history"

    greeting_exact = {
        "hi", "hello", "hey", "hii", "yo", "sup", "good morning", "good evening",
        "good afternoon", "thanks", "thank you", "ok", "okay", "help",
        "hi there", "hello there", "hey there", "how are you", "who are you",
        "what can you do", "nice to meet you",
    }
    clean_stripped = q.strip("?!., ")
    words = clean_stripped.split()
    if clean_stripped in greeting_exact or (
        words and len(words) <= 5 and words[0] in {"hi", "hello", "hey", "hii", "yo"} and not has_action_cue
    ):
        return "qa_general"

    qa_starters = (
        "who ", "what is ", "what are ", "what does ", "why ", "how ", "when ",
        "where ", "tell me about ", "explain ", "meaning of ", "difference between ",
        "can you explain", "do you know", "are you ", "who's ", "what's ",
    )
    is_factual_question = q.startswith(qa_starters) or ("?" in q and not has_action_cue)
    if is_factual_question and not any(
        k in q for k in ("playlist", "make ", "create ", "build ", "give me", "play ", "suggest", "recommend", "mix", "queue")
    ):
        return "qa_general"

    return "playlist"


@traceable(name="Router", run_type="chain")
def router_node(state: VerveAgentState) -> Dict[str, Any]:
    t0 = time.perf_counter()
    mode = (state.get("agent_mode") or "auto").lower().strip()
    q = (state.get("query") or "").lower()
    intent = _classify_query_intent(q, mode)

    if intent == "qa_general":
        targets = ["playlist_builder"]
    elif mode == "history_only" or intent == "qa_history":
        targets = ["history_search"]
    elif mode == "new_releases_only":
        targets = ["new_released_one"]
    elif state.get("retry_count", 0) > 0:
        targets = ["new_released_one"]
    else:
        wants_history = any(
            k in q
            for k in (
                "last", "yesterday", "today", "seconds", "ago", "history", "recent",
                "played", "plays", "my playlist", "like i", "liked", "favorite", "favourite",
                "saved", "my vibe", "surprise", "not only", "blend",
            )
        )
        wants_web = any(
            k in q
            for k in (
                "new", "latest", "release", "released", "fresh", "trending", "2025", "2026",
                "drop", "discover", "suggest", "recommend", "make", "create", "build",
                "give", "playlist", "separate", "web", "website", "websites", "internet",
                "mood", "energetic", "energy", "upbeat", "uplifting", "happy", "cheer",
                "chill", "workout", "gym", "different", "good",
            )
        ) or bool(_detect_requested_languages(q))
        if wants_history and not wants_web:
            targets = ["history_search"]
        elif wants_web and not wants_history:
            # Also pull history if mood/music ask can benefit from blending, unless user specifically asked for separate/web-only
            if any(k in q for k in ("separate", "only from web", "not from recent", "fresh", "new")):
                targets = ["new_released_one"]
            else:
                targets = ["history_search", "new_released_one"]
        else:
            targets = ["history_search", "new_released_one"]

    ms = int((time.perf_counter() - t0) * 1000)
    return {
        "intent": intent,
        "route_targets": targets,
        "trace_steps": [
            {
                "agent": "Router",
                "status": "ok",
                "duration_ms": ms,
                "candidate_count": len(targets),
                "detail": f"Intent={intent} -> dispatched to {', '.join(targets)}",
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


_LANGUAGE_BUCKETS = {
    "telugu": ("Latest Telugu", "teluguLatest"),
    "tollywood": ("Latest Telugu", "teluguLatest"),
    "hindi": ("Latest Hindi", "hindiLatest"),
    "bollywood": ("Latest Hindi", "hindiLatest"),
    "tamil": ("Latest Tamil", "tamilLatest"),
    "kollywood": ("Latest Tamil", "tamilLatest"),
    "english": ("Global Trending", "globalHits"),
    "global": ("Global Trending", "globalHits"),
}

_LANG_ALIAS_TO_CANONICAL = {
    "tollywood": "telugu",
    "bollywood": "hindi",
    "kollywood": "tamil",
}

_SAD_TRACK_KEYWORDS = (
    "sad", "heartbreak", "breakup", "broke", "broken", "pain", "alone", "lonely",
    "cry", "crying", "tears", "sorrow", "melancholy", "fitoor", "judaa", "tadap",
    "bewafa", "bekhayali", "channa mereya", "humdard", "agar tum", "tujhe kitna",
    "barbaad", "viraham", "badmind", "unplugged", "slowed", "reverb", "grief",
)

_ENERGETIC_TRACK_KEYWORDS = (
    "dance", "party", "naatu", "kurchi", "ramuloo", "butta bomma", "seeti",
    "fear song", "dhoom", "mass", "energy", "energetic", "upbeat", "happy",
    "levitating", "blinding lights", "uptown funk", "cant stop", "can't stop",
    "workout", "gym", "pump", "dj", "remix", "peppy", "groove", "vibe",
    "chuttamalle", "arabic kuthu", "jigelu", "blockbuster", "celebration",
)


def _detect_requested_languages(raw_query: str) -> List[str]:
    q_low = (raw_query or "").lower()
    langs = [
        "telugu",
        "hindi",
        "tamil",
        "kannada",
        "malayalam",
        "punjabi",
        "marathi",
        "bengali",
        "english",
        "bollywood",
        "tollywood",
        "kollywood",
        "kpop",
    ]
    return [lang for lang in langs if lang in q_low]


def _canonical_requested_langs(requested_langs: List[str]) -> Set[str]:
    return {_LANG_ALIAS_TO_CANONICAL.get(l.lower(), l.lower()) for l in requested_langs if l}


def _track_matches_sad_heuristic(track: Dict[str, Any]) -> bool:
    blob = " ".join([
        str(track.get("name") or ""),
        str(track.get("albumName") or ""),
        str(track.get("genre") or ""),
        " ".join(str(a.get("name") or "") for a in (track.get("artists") or []) if isinstance(a, dict)),
    ]).lower()
    return any(k in blob for k in _SAD_TRACK_KEYWORDS)


def _track_matches_energetic_heuristic(track: Dict[str, Any]) -> bool:
    blob = " ".join([
        str(track.get("name") or ""),
        str(track.get("albumName") or ""),
        str(track.get("curatedPlaylist") or ""),
        str(track.get("reason") or ""),
    ]).lower()
    return any(k in blob for k in _ENERGETIC_TRACK_KEYWORDS)


def _track_language_compatible(track: Dict[str, Any], canonical_langs: Set[str]) -> bool:
    if not canonical_langs:
        return True
    explicit_lang = str(track.get("language") or "").strip().lower()
    if explicit_lang:
        return explicit_lang in canonical_langs
    blob = " ".join([
        str(track.get("name") or ""),
        str(track.get("albumName") or ""),
        str(track.get("genre") or ""),
        str(track.get("reason") or ""),
        str(track.get("curatedPlaylist") or ""),
    ]).lower()
    other_langs = {"telugu", "hindi", "tamil", "punjabi", "kannada", "malayalam", "english", "kpop"} - canonical_langs
    for other in other_langs:
        if other in blob and not any(req in blob for req in canonical_langs):
            return False
    return True


def _analyze_mood_profile(raw_query: str) -> Dict[str, Any]:
    q_low = (raw_query or "").lower()
    explicit_sad = any(k in q_low for k in ("sad song", "sad songs", "sad playlist", "heartbreak", "breakup", "melancholy"))
    bad_mood = any(k in q_low for k in ("bad", "low", "down", "upset", "depressed", "terrible", "mood off", "cheer", "stressed"))
    wants_energetic = any(k in q_low for k in ("energetic", "energy", "upbeat", "uplifting", "pump", "workout", "gym", "party", "dance", "peppy", "happy"))
    wants_chill = any(k in q_low for k in ("chill", "relax", "sleep", "calm", "lofi", "peaceful"))
    wants_web_separate = any(k in q_low for k in ("web", "website", "websites", "internet", "online", "separate", "different", "entire"))

    if wants_energetic or (bad_mood and any(k in q_low for k in ("good", "energetic", "boost", "cheer"))):
        target_mood = "uplifting_energetic"
    elif bad_mood and not explicit_sad:
        target_mood = "uplifting_feelgood"
    elif explicit_sad:
        target_mood = "sad_melancholy"
    elif wants_chill:
        target_mood = "chill_relaxing"
    else:
        target_mood = "general"

    return {
        "target_mood": target_mood,
        "wants_energetic": wants_energetic,
        "is_bad_mood": bad_mood,
        "wants_web_separate": wants_web_separate,
    }


def _extract_catalog_search_terms(raw_query: str) -> str:
    """Extract focused language, mood, and artist keywords for live catalog search."""
    stop_words = {
        "what", "did", "i", "im", "am", "is", "are", "was", "were", "be", "been",
        "listen", "to", "played", "play", "suggest", "recommend", "make", "create",
        "build", "give", "want", "need", "help", "can", "could", "would", "will",
        "songs", "song", "music", "tracks", "track", "based", "on", "my", "recent",
        "history", "playlist", "playlists", "mixed", "mix", "with", "new", "drops",
        "drop", "release", "releases", "released", "latest", "fresh", "from", "the",
        "and", "or", "for", "me", "some", "good", "please", "yesterday", "today", "last",
        "night", "days", "seconds", "ago", "back", "in", "you", "just", "mood", "feel",
        "feeling", "too", "very", "so", "really", "bad", "sad", "low", "down", "upset",
        "surprise", "liked", "favorite", "favorites", "favourite", "saved", "of", "a",
        "if", "suppose", "separate", "entire", "web", "website", "websites", "different",
        "kinds", "kind", "things", "through", "not", "only", "also", "should", "got", "it",
    }
    words = [w.strip(".,?!\"'") for w in (raw_query or "").split()]
    lang_set = set(_detect_requested_languages(raw_query))
    lang_words = [w for w in words if w.lower() in lang_set]
    other_words = [w for w in words if w and w.lower() not in stop_words and w.lower() not in lang_set]

    mood_profile = _analyze_mood_profile(raw_query)
    target_mood = mood_profile["target_mood"]
    mood_hint = ""
    if target_mood == "uplifting_energetic":
        mood_hint = "high energy upbeat feel good dance"
    elif target_mood == "uplifting_feelgood":
        mood_hint = "feel good uplifting melody"
    elif target_mood == "chill_relaxing":
        mood_hint = "chill melody"
    elif target_mood == "sad_melancholy":
        mood_hint = "emotional soulful melody"

    ordered = lang_words + other_words
    if ordered or mood_hint:
        core = " ".join(ordered[:4])
        parts = [p for p in (core, mood_hint, "songs") if p]
        return " ".join(parts)
    return "latest trending songs 2026"


def _build_web_search_queries(raw_query: str, requested_langs: List[str], mood_profile: Dict[str, Any]) -> tuple[List[str], List[str]]:
    primary_search = _extract_catalog_search_terms(raw_query)
    lang_prefix = " ".join(requested_langs[:2]).strip()
    target_mood = mood_profile["target_mood"]

    song_queries: List[str] = [primary_search]
    playlist_queries: List[str] = []

    if target_mood == "uplifting_energetic":
        if lang_prefix:
            song_queries.extend([
                f"{lang_prefix} upbeat energetic dance party songs",
                f"{lang_prefix} feel good positive vibe hits",
            ])
            playlist_queries.extend([
                f"{lang_prefix} feel good energetic songs",
                f"{lang_prefix} dance party hits",
            ])
        else:
            song_queries.extend([
                "high energy feel good upbeat pop dance hits",
                "energetic mood booster happy workout songs",
            ])
            playlist_queries.extend([
                "high energy mood booster happy songs",
                "feel good upbeat energetic hits",
            ])
    elif target_mood == "uplifting_feelgood":
        if lang_prefix:
            song_queries.extend([
                f"{lang_prefix} feel good happy melodies",
                f"{lang_prefix} energetic uplifting hits",
            ])
            playlist_queries.extend([f"{lang_prefix} feel good songs"])
        else:
            song_queries.extend([
                "feel good uplifting happy hits",
                "positive energy mood booster songs",
            ])
            playlist_queries.extend(["feel good mood booster songs"])
    elif target_mood == "chill_relaxing":
        prefix = f"{lang_prefix} " if lang_prefix else ""
        song_queries.append(f"{prefix}chill acoustic relaxing melody songs".strip())
        playlist_queries.append(f"{prefix}chill relaxing songs".strip())
    elif lang_prefix:
        song_queries.append(f"{lang_prefix} top popular trending songs")
        playlist_queries.append(f"{lang_prefix} top hits playlist")
    else:
        playlist_queries.append(f"{primary_search} playlist")

    return list(dict.fromkeys(song_queries))[:3], list(dict.fromkeys(playlist_queries))[:2]


async def _gemini_web_discovery_seeds(query: str, requested_langs: List[str], mood_profile: Dict[str, Any]) -> tuple[List[str], List[str]]:
    gemini_key = _get_gemini_key()
    if not gemini_key:
        return [], []
    try:
        llm = gemini_utils.create_gemini_llm(gemini_key, temperature=0.35, timeout=6)
        lang_text = ", ".join(requested_langs) if requested_langs else "any popular global + Indian languages matching the query"
        target_mood = mood_profile.get("target_mood", "general")
        prompt = (
            "You are a music web discovery planner. Return ONLY compact single-line JSON with NO markdown and NO newlines inside strings:\n"
            "{\"web_queries\": [\"2 concise search phrases\"], \"seed_songs\": [\"up to 6 real famous Song Title Artist names\"]}\n"
            f"Rules: Target mood={target_mood}. Target language={lang_text}. "
            "If user is in a bad/low mood and did NOT ask for sad songs, choose genuinely UPLIFTING, ENERGIZING, HAPPY songs — NEVER sad or heartbreak songs.\n"
            f"User request: {query}"
        )
        msg = await asyncio.wait_for(llm.ainvoke(prompt), timeout=6.5)
        parsed = gemini_utils.parse_gemini_json(msg.content)
        wq = [str(x).strip() for x in (parsed.get("web_queries") or []) if str(x).strip()][:2]
        seeds = [str(x).strip() for x in (parsed.get("seed_songs") or []) if str(x).strip()][:6]
        return wq, seeds
    except Exception:
        return [], []


@traceable(name="New Released One", run_type="tool")
async def new_released_one_node(state: VerveAgentState) -> Dict[str, Any]:
    t0 = time.perf_counter()
    query = (state.get("query") or "").strip()
    uid = state["user_id"]
    skipped = db.get_skipped_track_ids(uid)
    retry = state.get("retry_count", 0)

    candidates: List[Dict[str, Any]] = []
    seen: set[str] = set()

    requested_langs = _detect_requested_languages(query)
    canonical_langs = _canonical_requested_langs(requested_langs)
    mood_profile = _analyze_mood_profile(query)
    is_release_ask = (
        any(w in query.lower() for w in ("new", "latest", "release", "fresh", "trending", "drop"))
        or bool(requested_langs)
        or retry > 0
    )
    search_terms = _extract_catalog_search_terms(query) if retry == 0 else "trending hits latest songs"
    web_song_qs, web_pl_qs = _build_web_search_queries(query, requested_langs, mood_profile)

    plan_coro = (
        _gemini_web_discovery_seeds(query, requested_langs, mood_profile)
        if retry == 0
        else asyncio.sleep(0, result=([], []))
    )

    if is_release_ask:
        feeds_res, search_res, plan_res = await asyncio.gather(
            music_service.get_home_feeds(),
            music_service.search_all(search_terms),
            plan_coro,
            return_exceptions=True,
        )
    else:
        feeds_res = None
        search_res, plan_res = await asyncio.gather(
            music_service.search_all(search_terms),
            plan_coro,
            return_exceptions=True,
        )

    extra_queries, seed_songs = plan_res if isinstance(plan_res, tuple) else ([], [])
    merged_song_qs = list(dict.fromkeys(extra_queries + web_song_qs))[:3]

    web_tracks_res: Any = []
    if hasattr(music_service, "discover_web_music"):
        try:
            web_tracks_res = await music_service.discover_web_music(
                song_queries=merged_song_qs,
                playlist_queries=web_pl_qs,
                requested_langs=list(canonical_langs),
                seed_queries=seed_songs,
                limit=22,
            )
        except Exception:
            web_tracks_res = []

    def _push_candidate(raw: Dict[str, Any], default_reason: str) -> None:
        tid = str(raw.get("id") or "")
        if not tid or tid in seen or tid in skipped:
            return
        if not _track_language_compatible(raw, canonical_langs):
            return
        seen.add(tid)
        rag_memory.index_track_vector(raw)
        pl_name = str(raw.get("curatedPlaylist") or "").strip()
        reason = f"From web playlist: {pl_name}" if pl_name else default_reason
        candidates.append(_normalize_track_card(raw, "New Released One", reason))

    # 1. Multi-source web discovery tracks first (JioSaavn + YTMusic multi-query + curated playlists + iTunes/Gemini seeds)
    if isinstance(web_tracks_res, list):
        for raw in web_tracks_res:
            if isinstance(raw, dict):
                _push_candidate(raw, "Discovered from web music search")

    # 2. Live search_all results
    if isinstance(search_res, dict):
        for raw in search_res.get("tracks") or []:
            _push_candidate(raw, "Trending hit for you")

    # 3. Language-matched fresh release feeds
    if isinstance(feeds_res, dict):
        selected_buckets = []
        for lang in requested_langs:
            bucket = _LANGUAGE_BUCKETS.get(lang)
            if bucket and bucket not in selected_buckets:
                selected_buckets.append(bucket)
        if not selected_buckets:
            selected_buckets = [
                ("Latest Telugu", "teluguLatest"),
                ("Latest Hindi", "hindiLatest"),
                ("Latest Tamil", "tamilLatest"),
                ("Global Trending", "globalHits"),
            ]
        for bucket_name, feed_key in selected_buckets:
            tracks = feeds_res.get(feed_key) or ([] if feed_key != "globalHits" else feeds_res.get("globalTop") or [])
            for raw in tracks:
                _push_candidate(raw, f"{bucket_name} release")

    ms = int((time.perf_counter() - t0) * 1000)
    return {
        "new_release_candidates": candidates[:24],
        "trace_steps": [
            {
                "agent": "New Released One",
                "status": "ok" if candidates else "empty",
                "duration_ms": ms,
                "candidate_count": len(candidates[:24]),
                "detail": f"Web & catalog discovery fetched {len(candidates[:24])} verified playable tracks",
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
        msg = f"Built a {len(tracks)}-song mix blending your Liked Songs with fresh web picks for \"{query}\"."
    elif liked_cnt:
        msg = f"Put together {len(tracks)} songs from your Liked Songs and recent favorites—press play whenever you're ready."
    elif hist_cnt and new_cnt:
        msg = f"Queued {len(tracks)} songs for \"{query}\"—blending fitting recent favorites with fresh web discoveries."
    elif hist_cnt:
        msg = f"Brought back {len(tracks)} songs matching \"{query}\" from what you played earlier."
    else:
        msg = f"Turned up {len(tracks)} fresh picks from across web music catalogs for \"{query}\"—ready to press play."
    if skipped_count:
        msg += f" ({skipped_count} skipped song(s) left out.)"
    return msg


def _deterministic_qa_reply(query: str, hist_items: List[Dict[str, Any]], intent: str) -> str:
    if intent == "qa_history":
        if not hist_items:
            return "You don't have enough recent listening history yet for me to analyze. Play a few songs first and ask me again!"
        sad_names = [t["name"] for t in hist_items if _track_matches_sad_heuristic(t)]
        good_names = [t["name"] for t in hist_items if not _track_matches_sad_heuristic(t)]
        parts = []
        if good_names:
            parts.append(f"Uplifting / good-vibe tracks in your recent plays: {', '.join(good_names[:5])}.")
        if sad_names:
            parts.append(f"Slower / emotional songs to skip when you want positive energy: {', '.join(sad_names[:5])}.")
        return " ".join(parts) if parts else f"Recent plays include: {', '.join(t['name'] for t in hist_items[:5])}."

    q_low = (query or "").strip().lower()
    if any(g in q_low for g in ("hi", "hello", "hey", "morning", "evening", "help")):
        return "Hey! I'm Verve AI DJ. Ask me to build mood or language playlists from your history + the web, analyze your recent plays, or answer any music question."
    return "Ask me anything about artists, songs, or your mood—or tell me what kind of playlist you want and I'll search across the web for you."


@traceable(name="Playlist Builder", run_type="chain")
async def playlist_builder_node(state: VerveAgentState) -> Dict[str, Any]:
    t0 = time.perf_counter()
    uid = state["user_id"]
    query = state["query"]
    intent = state.get("intent") or "playlist"
    skipped = db.get_skipped_track_ids(uid)

    merged_pool: List[Dict[str, Any]] = []
    verified_by_id: Dict[str, Dict[str, Any]] = {}

    for src in (state.get("history_candidates") or []) + (state.get("new_release_candidates") or []):
        tid = str(src.get("id") or "")
        if not tid or tid in skipped or tid in verified_by_id:
            continue
        verified_by_id[tid] = src
        merged_pool.append(src)

    # Pure conversational / trivia Q&A path — answer clearly without forcing random songs
    if intent == "qa_general":
        reply = _deterministic_qa_reply(query, [], intent)
        engine_mode = "local-qa + langgraph"
        gemini_key = _get_gemini_key()
        if gemini_key:
            try:
                model_name = gemini_utils.get_gemini_model()
                llm = gemini_utils.create_gemini_llm(gemini_key, temperature=0.35, timeout=12)
                prompt = (
                    "You are Verve AI DJ, a helpful, knowledgeable music assistant. Answer the user's question clearly and directly in 2-4 concise sentences.\n"
                    "Return ONLY single-line valid JSON with NO raw newlines inside string values, using keys \"reply\" and \"selected_ids\" ([]).\n\n"
                    f"User Question: {query}"
                )
                ai_msg = await llm.ainvoke(prompt)
                parsed = gemini_utils.parse_gemini_json(ai_msg.content)
                if isinstance(parsed.get("reply"), str) and parsed["reply"].strip():
                    reply = parsed["reply"].strip()
                engine_mode = f"{model_name} + langgraph"
            except Exception as exc:
                print(f"[verve-ai] Gemini QA fallback used: {exc}")

        ms = int((time.perf_counter() - t0) * 1000)
        return {
            "final_tracks": [],
            "assistant_reply": reply,
            "grounding_ok": True,
            "engine_mode": engine_mode,
            "retry_count": state.get("retry_count", 0),
            "trace_steps": [
                {
                    "agent": "Playlist Builder",
                    "status": "qa-answered",
                    "duration_ms": ms,
                    "candidate_count": 0,
                    "detail": "Answered user question directly without forcing unwanted tracks",
                }
            ],
        }

    hist_items = [t for t in merged_pool if t.get("source_agent") == "History Search"]
    new_items = [t for t in merged_pool if t.get("source_agent") == "New Released One"]
    requested_langs = _detect_requested_languages(query)
    canonical_langs = _canonical_requested_langs(requested_langs)
    mood_profile = _analyze_mood_profile(query)
    target_mood = mood_profile["target_mood"]

    # Classify & filter history vs web items for mood & language appropriateness
    good_hist = [
        t for t in hist_items
        if _track_language_compatible(t, canonical_langs)
        and not (target_mood in ("uplifting_energetic", "uplifting_feelgood") and _track_matches_sad_heuristic(t))
    ]
    if target_mood == "uplifting_energetic":
        energetic_first_hist = sorted(good_hist, key=lambda t: not _track_matches_energetic_heuristic(t))
        energetic_first_new = sorted(new_items, key=lambda t: not _track_matches_energetic_heuristic(t))
    else:
        energetic_first_hist = good_hist
        energetic_first_new = new_items

    # Prioritize web discoveries ahead of history when user asks for specific language, bad-mood uplift, or separate web mix
    prioritize_web = bool(canonical_langs) or mood_profile["wants_web_separate"] or target_mood in ("uplifting_energetic", "uplifting_feelgood")
    interleaved: List[Dict[str, Any]] = []
    if intent == "qa_history":
        interleaved = hist_items[:18]
        final_tracks: List[Dict[str, Any]] = []
        assistant_reply = _deterministic_qa_reply(query, hist_items, intent)
    elif prioritize_web and energetic_first_new:
        capped_hist = [] if mood_profile["wants_web_separate"] else energetic_first_hist[:3]
        fallback_ordered = energetic_first_new + capped_hist
        final_tracks = fallback_ordered[:10]
        # Give Gemini full visibility of web items + fitting history items so it can explain & blend intelligently
        interleaved = (energetic_first_new[:18] + energetic_first_hist[:6] + [t for t in hist_items if t not in energetic_first_hist][:4])[:26]
        assistant_reply = _deterministic_playlist_summary(query, final_tracks, len(skipped))
    else:
        for i in range(max(len(energetic_first_hist), len(energetic_first_new))):
            if i < len(energetic_first_hist):
                interleaved.append(energetic_first_hist[i])
            if i < len(energetic_first_new):
                interleaved.append(energetic_first_new[i])
        if not interleaved:
            interleaved = merged_pool[:18]
        final_tracks = interleaved[:10]
        assistant_reply = _deterministic_playlist_summary(query, final_tracks, len(skipped))

    engine_mode = "local-hybrid-rag + langgraph"

    gemini_key = _get_gemini_key()
    if gemini_key and (interleaved or intent == "qa_history"):
        try:
            model_name = gemini_utils.get_gemini_model()
            llm = gemini_utils.create_gemini_llm(gemini_key, temperature=0.25, timeout=15)
            catalog_json = [
                {
                    "id": t["id"],
                    "title": t["name"],
                    "album": t.get("albumName") or "",
                    "artist": ", ".join(a["name"] for a in t.get("artists", [])),
                    "language": t.get("language") or "",
                    "source": "recent_plays" if t.get("source_agent") == "History Search" else "web_discovery",
                    "note": t.get("reason") or "",
                }
                for t in interleaved[:26]
            ]
            if intent == "qa_history":
                prompt = (
                    "You are Verve AI DJ. The user is asking a question about their recent listening history.\n"
                    "Identify which recent_plays tracks are sad/emotional/slow vs upbeat/good/happy using title, album, and artist.\n"
                    "Answer directly in 2-4 helpful sentences inside \"reply\", and optionally include matching id strings in \"selected_ids\" (or [] if none match).\n"
                    "NEVER invent or modify any id. Return ONLY single-line valid JSON with NO raw newlines inside string values.\n\n"
                    f"User Question: {query}\n\nRecent Listening History:\n{json.dumps(catalog_json, ensure_ascii=False)}"
                )
            else:
                lang_rule = (
                    f"STRICT LANGUAGE RULE: User specifically requested {', '.join(sorted(canonical_langs))}. Select ONLY songs in that language unless almost none are in the candidate list."
                    if canonical_langs
                    else "Match the language variety appropriate for a broad upbeat/mood-lifting mix."
                )
                mood_rule = (
                    "MOOD & HISTORY RULE: User is feeling low/bad or wants uplifting/energetic songs. You MUST identify sad, heartbreak, or slow melancholy songs in recent_plays and EXCLUDE them. "
                    "Keep at most 2 genuinely upbeat/feel-good recent_plays tracks (only if they match language and energetic mood) and fill the rest with high-energy/uplifting web_discovery tracks."
                    if target_mood in ("uplifting_energetic", "uplifting_feelgood")
                    else "Blend recent_plays and web_discovery tracks that match the user's exact request."
                )
                separate_rule = (
                    "SEPARATE WEB PLAYLIST RULE: Prioritize fresh web_discovery songs rather than repeating recent plays."
                    if mood_profile["wants_web_separate"]
                    else ""
                )
                prompt = (
                    "You are Verve AI DJ (Playlist Builder). Curate UP TO 10 verified tracks ONLY from the JSON list below.\n"
                    f"{lang_rule}\n{mood_rule}\n{separate_rule}\n"
                    "NEVER invent, modify, or guess any track id. Return ONLY single-line valid JSON with NO raw newlines inside string values, "
                    "using keys \"reply\" (1-2 warm sentences explaining which mood/language vibe you picked and if sad/off-mood recent plays were filtered out) and \"selected_ids\" (array of exact id strings).\n\n"
                    f"User Request: {query}\n\nVerified Candidates:\n{json.dumps(catalog_json, ensure_ascii=False)}"
                )
            ai_msg = await llm.ainvoke(prompt)
            parsed = gemini_utils.parse_gemini_json(ai_msg.content)
            picked = []
            for raw_id in parsed.get("selected_ids") or []:
                clean_id = str(raw_id)
                if clean_id in verified_by_id and clean_id not in {p["id"] for p in picked}:
                    picked.append(verified_by_id[clean_id])
            if picked:
                final_tracks = picked
            elif intent == "qa_history":
                final_tracks = []
            if isinstance(parsed.get("reply"), str) and parsed["reply"].strip():
                assistant_reply = parsed["reply"].strip()
            engine_mode = f"{model_name} + langgraph"
        except Exception as exc:
            print(f"[verve-ai] Gemini playlist builder fallback used: {exc}")

    if intent == "qa_history":
        grounding_ok = all(t["id"] in verified_by_id for t in final_tracks)
    else:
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
    if state.get("intent") in ("qa_general", "qa_history"):
        return "done"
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
        {
            "history_search": "history_search",
            "new_released_one": "new_released_one",
            "playlist_builder": "playlist_builder",
        },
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
        "intent": "playlist",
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
