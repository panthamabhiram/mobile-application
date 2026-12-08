import asyncio
import base64
import hashlib
import html
import math
import os
import re
import tempfile
import time
import unicodedata
from typing import Any, Dict, List, Optional, Set, Tuple

import httpx
import yt_dlp
from ytmusicapi import YTMusic

from app.services import lyrics_translator

ytmusic = YTMusic()


def _stable_hash_int(value: str, mod: int = 1000000) -> int:
    digest = hashlib.sha1((value or "").encode("utf-8")).hexdigest()
    return int(digest[:8], 16) % mod

ACCENT_PALETTE = [
    "#9b1c64",
    "#1a6b73",
    "#8d5524",
    "#1e4fa3",
    "#a6261f",
    "#3f51b5",
    "#1db954",
    "#7b1fa2",
    "#b06239",
]


def pick_accent(seed: str) -> str:
    h = 0
    for ch in seed:
        h = (h * 31 + ord(ch)) & 0xFFFFFFFF
    return ACCENT_PALETTE[h % len(ACCENT_PALETTE)]


def upscale_yt_thumb(thumbnails: Optional[List[Dict[str, Any]]]) -> str:
    if not thumbnails:
        return ""
    url = thumbnails[-1].get("url", "")
    # Upgrade lh3.googleusercontent.com sizes to 600x600; leave yt3/i.ytimg untouched so ORB/CDN never blocks
    if "lh3.googleusercontent.com" in url:
        url = re.sub(r"=w\d+-h\d+[^&]*$", "=w600-h600-l90-rj", url)
    return url


def parse_duration_ms(dur_str: Optional[str], duration_seconds: Optional[int] = None) -> int:
    if duration_seconds and duration_seconds > 0:
        return int(duration_seconds) * 1000
    if not dur_str:
        return 180000
    parts = [int(p) for p in dur_str.split(":") if p.isdigit()]
    if len(parts) == 2:
        return (parts[0] * 60 + parts[1]) * 1000
    if len(parts) == 3:
        return (parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000
    return 180000


def map_yt_song(item: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    vid = item.get("videoId")
    title = item.get("title")
    if not vid or not title:
        return None

    artists_raw = item.get("artists") or []
    artists = []
    for idx, a in enumerate(artists_raw):
        name = a.get("name") or "Unknown Artist"
        aid = a.get("id") or f"yt-art-{_stable_hash_int(name)}"
        artists.append({"id": aid, "name": name, "uri": f"spotify:artist:{aid}"})
    if not artists:
        artists = [{"id": "yt-art-unknown", "name": "Unknown Artist", "uri": "spotify:artist:yt-art-unknown"}]

    album_obj = item.get("album") or {}
    album_id = album_obj.get("id") or f"yt-alb-{vid}"
    album_name = album_obj.get("name") or title
    thumb = upscale_yt_thumb(item.get("thumbnails"))
    duration_ms = parse_duration_ms(item.get("duration"), item.get("duration_seconds"))
    accent = pick_accent(album_name or title)

    return {
        "id": vid,
        "name": title,
        "uri": f"spotify:track:{vid}",
        "albumId": album_id,
        "albumName": album_name,
        "artists": artists,
        "duration_ms": duration_ms,
        "explicit": bool(item.get("isExplicit", False)),
        "track_number": 1,
        "playCount": 12000000 + _stable_hash_int(vid, 75000000),
        "images": [{"url": thumb, "width": 600, "height": 600}] if thumb else [],
        "accentColor": accent,
        "previewUrl": f"/api/stream/{vid}",
        "genre": "Full Audio",
        "source": "youtube",
        "lyrics": [],
    }


def map_yt_album(item: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    bid = item.get("browseId")
    title = item.get("title")
    if not bid or not title:
        return None
    artists = [
        {"id": a.get("id") or f"yt-art-{_stable_hash_int(a.get('name', ''), 100000)}", "name": a.get("name", "Artist"), "uri": f"spotify:artist:{a.get('id') or 'x'}"}
        for a in (item.get("artists") or [])
    ]
    thumb = upscale_yt_thumb(item.get("thumbnails"))
    return {
        "id": bid,
        "name": title,
        "uri": f"spotify:album:{bid}",
        "album_type": (item.get("type") or "album").lower() if (item.get("type") or "").lower() in ("album", "single", "compilation") else "album",
        "release_date": str(item.get("year") or "2025"),
        "images": [{"url": thumb, "width": 600, "height": 600}] if thumb else [],
        "artists": artists or [{"id": "yt-art-unknown", "name": "Various Artists", "uri": "spotify:artist:yt-art-unknown"}],
        "accentColor": pick_accent(title),
        "label": "Full Album",
        "copyright": "",
        "trackIds": [],
        "source": "youtube",
    }


def map_yt_artist(item: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    cid = item.get("browseId")
    name = item.get("artist") or item.get("title")
    if not cid or not name:
        return None
    thumb = upscale_yt_thumb(item.get("thumbnails"))
    return {
        "id": cid,
        "name": name,
        "uri": f"spotify:artist:{cid}",
        "images": [{"url": thumb, "width": 600, "height": 600}] if thumb else [],
        "genres": ["Music"],
        "monthlyListeners": 5000000 + _stable_hash_int(cid, 25000000),
        "verified": True,
        "bio": f"{name} — full catalog powered by FastAPI & YouTube Music.",
        "accentColor": pick_accent(name),
        "source": "youtube",
    }


def map_yt_playlist(item: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    pid = item.get("browseId")
    if not pid:
        return None
    clean_id = pid[2:] if pid.startswith("VL") else pid
    title = item.get("title") or "Playlist"
    author = item.get("author") or "Curated"
    thumb = upscale_yt_thumb(item.get("thumbnails"))
    return {
        "id": clean_id,
        "name": title,
        "uri": f"spotify:playlist:{clean_id}",
        "description": f"Curated playlist by {author} • Full-length songs",
        "owner": {"id": "ytmusic", "display_name": author},
        "public": True,
        "collaborative": False,
        "followers": 120000 + _stable_hash_int(clean_id, 900000),
        "images": [{"url": thumb, "width": 600, "height": 600}] if thumb else [],
        "accentColor": pick_accent(title),
        "trackIds": [],
        "source": "youtube",
    }


# Simple TTL caches, shared HTTP client, & single-flight extraction locks
_search_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_web_search_cache: Dict[str, Tuple[float, List[Dict[str, Any]]]] = {}
_saavn_download_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_home_cache: Optional[Tuple[float, Dict[str, Any]]] = None
_stream_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_stream_locks: Dict[str, asyncio.Lock] = {}
_lyrics_cache: Dict[str, List[Dict[str, Any]]] = {}
_extract_sem = asyncio.Semaphore(4)
_prefetch_tasks: Set[asyncio.Task[Any]] = set()
_http_client: Optional[httpx.AsyncClient] = None
_http_client_loop: Optional[asyncio.AbstractEventLoop] = None


def _get_http_client() -> httpx.AsyncClient:
    global _http_client, _http_client_loop
    try:
        running_loop = asyncio.get_running_loop()
    except RuntimeError:
        running_loop = None

    if _http_client is None or _http_client.is_closed or (_http_client_loop is not None and _http_client_loop is not running_loop):
        _http_client = httpx.AsyncClient(
            timeout=httpx.Timeout(connect=5.0, read=8.0, write=5.0, pool=5.0),
            follow_redirects=True,
            headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"},
            limits=httpx.Limits(max_connections=30, max_keepalive_connections=15),
        )
        _http_client_loop = running_loop
    return _http_client


async def close_http_clients() -> None:
    global _http_client, _http_client_loop
    for task in list(_prefetch_tasks):
        task.cancel()
    _prefetch_tasks.clear()
    if _http_client is not None and not _http_client.is_closed:
        try:
            await _http_client.aclose()
        except Exception:
            pass
    _http_client = None
    _http_client_loop = None


def invalidate_stream_cache(video_id: str, quality: str = "auto") -> None:
    _stream_cache.pop(f"{video_id}:{quality}", None)


def _is_compilation_spam(track: Dict[str, Any]) -> bool:
    if int(track.get("duration_ms") or 0) > 480000:
        return True
    name_low = str(track.get("name") or "").lower()
    return any(
        spam in name_low
        for spam in ("top 100 songs", "best english songs", "non-stop", "non stop", "nonstop", "mashup", "megamix", "jukebox", "1 hour", "30 min", "background music", "royalty free")
    )


def _clean_yt_songs(items: List[Dict[str, Any]], allow_compilations: bool = False) -> List[Dict[str, Any]]:
    out = []
    for raw in items:
        t = map_yt_song(raw)
        if not t:
            continue
        if not allow_compilations and _is_compilation_spam(t):
            continue
        out.append(t)
    return out


async def search_all(query: str) -> Dict[str, Any]:
    key = query.strip().lower()
    now = time.time()
    if key in _search_cache and now - _search_cache[key][0] < 600:
        return _search_cache[key][1]

    def _run():
        songs_raw = ytmusic.search(query, filter="songs", limit=25)
        albums_raw = ytmusic.search(query, filter="albums", limit=10)
        artists_raw = ytmusic.search(query, filter="artists", limit=10)
        playlists_raw = ytmusic.search(query, filter="playlists", limit=10)
        return songs_raw, albums_raw, artists_raw, playlists_raw

    yt_res, saavn_res = await asyncio.gather(
        asyncio.wait_for(asyncio.to_thread(_run), timeout=15.0),
        search_jiosaavn_catalog(query, limit=15),
        return_exceptions=True,
    )

    if isinstance(yt_res, Exception):
        songs_raw, albums_raw, artists_raw, playlists_raw = [], [], [], []
    else:
        songs_raw, albums_raw, artists_raw, playlists_raw = yt_res

    allow_compilations = any(k in key for k in ("mashup", "nonstop", "non-stop", "jukebox", "top 100"))
    yt_tracks = _clean_yt_songs(songs_raw, allow_compilations=allow_compilations)
    saavn_tracks = saavn_res if isinstance(saavn_res, list) else []

    q_phon = {_phonetic_word(w) for w in _tokenize_words(query, drop_noise=True)}
    long_q = {w for w in q_phon if len(w) >= 5}

    def _track_phon_words(t: Dict[str, Any]) -> Set[str]:
        words: Set[str] = set()
        for cand in _title_search_candidates(t.get("name") or ""):
            words.update(_phonetic_word(w) for w in _tokenize_words(cand, drop_noise=True))
        return words

    # Bridge spelling differences (e.g. "Niluvaddam Ninne" -> YT finds "Niluvaddham" -> resolve 320kbps Saavn studio version)
    saavn_hits_anchor = any((_track_phon_words(t) & (long_q or q_phon)) for t in saavn_tracks[:5]) if q_phon else True
    if not saavn_hits_anchor and yt_tracks:
        anchor_yt = next((t for t in yt_tracks if _track_phon_words(t) & (long_q or q_phon)), None)
        if anchor_yt:
            anchor_title = _clean_song_title(anchor_yt.get("name") or "")
            if anchor_title and anchor_title.lower() != key:
                try:
                    extra_saavn = await search_jiosaavn_catalog(anchor_title, limit=8)
                    saavn_tracks = extra_saavn + saavn_tracks
                except Exception:
                    pass

    # Merge clean 320kbps JioSaavn studio tracks and YouTube tracks cleanly without duplicate Video Song uploads
    tracks: List[Dict[str, Any]] = []
    seen_sigs: Set[str] = set()
    saavn_album_roots: Set[Tuple[str, str]] = set()
    for s_trk in saavn_tracks:
        s_alb_words = {_phonetic_word(w) for w in _tokenize_words(str(s_trk.get("albumName") or ""), drop_noise=True)}
        for sw in _track_phon_words(s_trk):
            if len(sw) >= 5:
                for aw in s_alb_words:
                    if len(aw) >= 5:
                        saavn_album_roots.add((sw, aw))

    for t in saavn_tracks + yt_tracks:
        is_pipe_video = "|" in (t.get("name") or "") and any(
            k in (t.get("name") or "").lower() for k in ("video song", "video songs", "lyrical", "full video")
        )
        t_phon = _track_phon_words(t)
        if is_pipe_video and any(
            (pw, aw) in saavn_album_roots for pw in t_phon if len(pw) >= 5 for aw in t_phon if len(aw) >= 5
        ):
            continue
        phon_sigs = {
            "".join(_phonetic_word(w) for w in _tokenize_words(cand, drop_noise=True))
            for cand in _title_search_candidates(t.get("name") or "")
            if cand
        }
        phon_sigs.discard("")
        if not phon_sigs:
            tracks.append(t)
            continue
        primary_art = re.sub(r"[^a-z0-9]+", "", ((t.get("artists") or [{}])[0].get("name") or "").lower()[:10])
        if any(s in seen_sigs for s in phon_sigs):
            if is_pipe_video or t.get("source") == "saavn":
                continue
            if f"{next(iter(phon_sigs))}:{primary_art}" in seen_sigs:
                continue
        seen_sigs.update(phon_sigs)
        for s in phon_sigs:
            seen_sigs.add(f"{s}:{primary_art}")
        tracks.append(t)

    if q_phon:
        def _rank_key(t: Dict[str, Any]) -> Tuple[int, int, int, int, int]:
            tp = _track_phon_words(t)
            long_hit = len(tp & long_q)
            all_hit = len(tp & q_phon)
            has_match = 1 if (long_hit > 0 or all_hit > 0) else 0
            is_pipe_vid = 1 if "|" in (t.get("name") or "") and "video song" in (t.get("name") or "").lower() else 0
            return (has_match, long_hit, 1 if t.get("source") == "saavn" else 0, all_hit, 0 if is_pipe_vid else 1)

        tracks.sort(key=_rank_key, reverse=True)

    albums = [a for a in (map_yt_album(x) for x in albums_raw) if a]
    artists = [a for a in (map_yt_artist(x) for x in artists_raw) if a]
    playlists = [p for p in (map_yt_playlist(x) for x in playlists_raw) if p]

    payload = {
        "tracks": tracks[:30],
        "albums": albums,
        "artists": artists,
        "playlists": playlists,
    }
    _search_cache[key] = (now, payload)
    # Pre-warm top 4 search results in background for near-instant Play
    schedule_prefetch([t["id"] for t in payload["tracks"][:4]])
    return payload


async def get_home_feeds() -> Dict[str, Any]:
    global _home_cache
    now = time.time()
    if _home_cache and now - _home_cache[0] < 600:
        return _home_cache[1]

    def _fetch():
        telugu = ytmusic.search("telugu latest songs 2025 2026", filter="songs", limit=12)
        hindi = ytmusic.search("hindi latest songs bollywood 2025 2026", filter="songs", limit=12)
        tamil = ytmusic.search("tamil latest songs 2025 2026", filter="songs", limit=12)
        global_pop = ytmusic.search("global top pop hits 2025 2026", filter="songs", limit=12)
        playlists_in = ytmusic.search("top telugu hindi hits playlist", filter="playlists", limit=10)
        charts = ytmusic.get_charts("IN")
        return telugu, hindi, tamil, global_pop, playlists_in, charts

    telugu, hindi, tamil, global_pop, playlists_in, charts = await asyncio.wait_for(asyncio.to_thread(_fetch), timeout=20.0)

    top_artists = [a for a in (map_yt_artist(x) for x in charts.get("artists", [])[:12]) if a]
    featured_playlists = [p for p in (map_yt_playlist(x) for x in playlists_in) if p]

    payload = {
        "teluguLatest": _clean_yt_songs(telugu),
        "hindiLatest": _clean_yt_songs(hindi),
        "tamilLatest": _clean_yt_songs(tamil),
        "globalHits": _clean_yt_songs(global_pop),
        "topArtists": top_artists,
        "featuredPlaylists": featured_playlists,
    }
    _home_cache = (now, payload)
    # Pre-warm first few Telugu & Global tracks in background
    schedule_prefetch([t["id"] for t in payload["teluguLatest"][:3]] + [t["id"] for t in payload["globalHits"][:2]])
    return payload


async def get_album_detail(browse_id: str) -> Optional[Dict[str, Any]]:
    def _run():
        return ytmusic.get_album(browse_id)

    try:
        raw = await asyncio.wait_for(asyncio.to_thread(_run), timeout=15.0)
    except Exception:
        return None

    thumb = upscale_yt_thumb(raw.get("thumbnails"))
    title = raw.get("title") or "Album"
    accent = pick_accent(title)
    artists = [
        {"id": a.get("id") or f"yt-art-{idx}", "name": a.get("name", "Artist"), "uri": f"spotify:artist:{a.get('id') or idx}"}
        for idx, a in enumerate(raw.get("artists") or [])
    ]
    tracks = []
    for idx, t in enumerate(raw.get("tracks") or []):
        vid = t.get("videoId")
        if not vid:
            continue
        t_artists = [
            {"id": a.get("id") or f"yt-art-{i}", "name": a.get("name", "Artist"), "uri": f"spotify:artist:{a.get('id') or i}"}
            for i, a in enumerate(t.get("artists") or raw.get("artists") or [])
        ]
        tracks.append(
            {
                "id": vid,
                "name": t.get("title", "Track"),
                "uri": f"spotify:track:{vid}",
                "albumId": browse_id,
                "albumName": title,
                "artists": t_artists,
                "duration_ms": parse_duration_ms(t.get("duration"), t.get("duration_seconds")),
                "explicit": bool(t.get("isExplicit", False)),
                "track_number": idx + 1,
                "playCount": 9000000 + _stable_hash_int(vid, 50000000),
                "images": [{"url": thumb, "width": 600, "height": 600}] if thumb else [],
                "accentColor": accent,
                "previewUrl": f"/api/stream/{vid}",
                "genre": "Full Audio",
                "source": "youtube",
                "lyrics": [],
            }
        )

    album = {
        "id": browse_id,
        "name": title,
        "uri": f"spotify:album:{browse_id}",
        "album_type": (raw.get("type") or "album").lower() if (raw.get("type") or "").lower() in ("album", "single", "compilation") else "album",
        "release_date": str(raw.get("year") or "2025"),
        "images": [{"url": thumb, "width": 600, "height": 600}] if thumb else [],
        "artists": artists,
        "accentColor": accent,
        "label": "YouTube Music",
        "copyright": f"© {raw.get('year') or '2025'} {artists[0]['name'] if artists else ''}",
        "trackIds": [t["id"] for t in tracks],
        "source": "youtube",
    }
    return {"album": album, "tracks": tracks}


async def get_artist_detail(channel_id: str) -> Optional[Dict[str, Any]]:
    def _run():
        return ytmusic.get_artist(channel_id)

    try:
        raw = await asyncio.wait_for(asyncio.to_thread(_run), timeout=15.0)
    except Exception:
        return None

    name = raw.get("name") or "Artist"
    thumb = upscale_yt_thumb(raw.get("thumbnails"))
    accent = pick_accent(name)

    songs_raw = (raw.get("songs") or {}).get("results") or []
    tracks = [t for t in (map_yt_song(x) for x in songs_raw) if t]

    albums_raw = (raw.get("albums") or {}).get("results") or []
    singles_raw = (raw.get("singles") or {}).get("results") or []
    albums = []
    for x in albums_raw + singles_raw:
        bid = x.get("browseId")
        if not bid:
            continue
        athumb = upscale_yt_thumb(x.get("thumbnails"))
        albums.append(
            {
                "id": bid,
                "name": x.get("title", "Release"),
                "uri": f"spotify:album:{bid}",
                "album_type": "single" if x in singles_raw else "album",
                "release_date": str(x.get("year") or "2025"),
                "images": [{"url": athumb, "width": 600, "height": 600}] if athumb else [],
                "artists": [{"id": channel_id, "name": name, "uri": f"spotify:artist:{channel_id}"}],
                "accentColor": accent,
                "label": name,
                "copyright": "",
                "trackIds": [],
                "source": "youtube",
            }
        )

    artist = {
        "id": channel_id,
        "name": name,
        "uri": f"spotify:artist:{channel_id}",
        "images": [{"url": thumb, "width": 600, "height": 600}] if thumb else [],
        "genres": ["Full Catalog"],
        "monthlyListeners": 8500000 + _stable_hash_int(channel_id, 22000000),
        "verified": True,
        "bio": raw.get("description") or f"{name} — streaming full-length tracks via FastAPI.",
        "accentColor": accent,
        "source": "youtube",
    }
    return {"artist": artist, "tracks": tracks, "albums": albums}


async def get_playlist_detail(playlist_id: str) -> Optional[Dict[str, Any]]:
    def _run():
        return ytmusic.get_playlist(playlist_id, limit=40)

    try:
        raw = await asyncio.wait_for(asyncio.to_thread(_run), timeout=15.0)
    except Exception:
        return None

    title = raw.get("title") or "Playlist"
    thumb = upscale_yt_thumb(raw.get("thumbnails"))
    accent = pick_accent(title)
    tracks = [t for t in (map_yt_song(x) for x in (raw.get("tracks") or [])) if t]

    playlist = {
        "id": playlist_id,
        "name": title,
        "uri": f"spotify:playlist:{playlist_id}",
        "description": raw.get("description") or f"Curated playlist • {len(tracks)} full-length tracks",
        "owner": {"id": "ytmusic", "display_name": (raw.get("author") or {}).get("name", "Music")},
        "public": True,
        "collaborative": False,
        "followers": 250000,
        "images": [{"url": thumb, "width": 600, "height": 600}] if thumb else [],
        "accentColor": accent,
        "trackIds": [t["id"] for t in tracks],
        "isUserCreated": False,
    }
    return {"playlist": playlist, "tracks": tracks}


def _parse_lrc(lrc_text: str) -> List[Dict[str, Any]]:
    lines = []
    pat = re.compile(r"^\[(\d{2}):(\d{2})\.(\d{2,3})\](.*)$")
    for raw in lrc_text.splitlines():
        m = pat.match(raw.strip())
        if m:
            mins, secs, ms_str, words = m.groups()
            words = words.strip()
            if words:
                ms = int(ms_str.ljust(3, "0"))
                lines.append({"timeMs": (int(mins) * 60 + int(secs)) * 1000 + ms, "words": words})
    return lines


async def get_lyrics(video_id: str, title: str = "", artist: str = "") -> List[Dict[str, Any]]:
    if video_id in _lyrics_cache:
        return _lyrics_cache[video_id]

    parsed: List[Dict[str, Any]] = []

    # 1. Try LRCLIB for time-synced karaoke lyrics
    if title:
        clean_title = re.sub(r"\s*\(From.*?\)|\s*\[.*?\]", "", title, flags=re.IGNORECASE).strip()
        try:
            client = _get_http_client()
            r = await client.get("https://lrclib.net/api/search", params={"q": f"{clean_title} {artist}".strip()}, timeout=6.0)
            if r.status_code == 200:
                items = r.json()
                best = next((i for i in items if i.get("syncedLyrics")), items[0] if items else None)
                if best and best.get("syncedLyrics"):
                    parsed = _parse_lrc(best["syncedLyrics"])
                elif best and best.get("plainLyrics"):
                    parsed = [
                        {"timeMs": idx * 3500, "words": ln.strip()}
                        for idx, ln in enumerate(best["plainLyrics"].splitlines())
                        if ln.strip()
                    ]
        except Exception:
            pass

    # 2. Fallback to YTMusic watch playlist lyrics
    if not parsed and not video_id.startswith("saavn-"):
        def _yt_lyrics():
            watch = ytmusic.get_watch_playlist(video_id)
            lid = watch.get("lyrics")
            if not lid:
                return []
            lyr = ytmusic.get_lyrics(lid)
            text = (lyr or {}).get("lyrics") or ""
            return [{"timeMs": idx * 3500, "words": ln.strip()} for idx, ln in enumerate(text.splitlines()) if ln.strip()]

        try:
            parsed = await asyncio.wait_for(asyncio.to_thread(_yt_lyrics), timeout=12.0)
        except Exception:
            return []

    if parsed:
        parsed = await lyrics_translator.translate_lines_to_english(parsed)
        _lyrics_cache[video_id] = parsed
    return parsed


_last_stream_errors: Dict[str, str] = {}


def get_last_stream_error(video_id: str) -> str:
    return _last_stream_errors.get(video_id, "")


_TITLE_NOISE_WORDS = {
    "the", "a", "an", "and", "from", "with", "feat", "ft", "song", "songs",
    "full", "video", "audio", "official", "lyrical", "movie", "special", "version",
}

_KNOCKOFF_TAGS = (
    "karaoke", "instrumental", "piano", "hypertechno", "techno", "nightcore",
    "sped up", "speed up", "slowed", "reverb", "8d", "lofi", "lo-fi",
    "cover", "ringtone", "bgm", "mashup", "remix", "unplugged", "acoustic",
    "tribute", "originally performed",
)

_GENERIC_CHANNEL_WORDS = {
    "t series", "tseries", "t series telugu", "aditya music", "aditya music telugu",
    "aditya movies", "tips official", "tips telugu", "tips music", "mango music",
    "sony music", "sony music south", "sony music india", "sonymusicindiavevo",
    "zeemusic", "zee music", "zee music company", "saregama", "lahari", "lahari music",
    "think music", "think music india", "yrf", "geetha arts", "silly monks",
    "vevo", "various artists", "unknown artist",
}

_COMMON_SURNAMES = {"singh", "kumar", "khan", "sharma", "rao", "malik", "devi", "roy", "das", "reddy", "nair", "shinde"}
_INLINE_VIDEO_NOISE_RE = re.compile(
    r"\b(?:full\s+video\s+songs?|video\s+songs?|full\s+audio\s+songs?|audio\s+songs?|lyrical\s+video|lyrical|full\s+song|4k|hd|teaser|promo)\b",
    flags=re.IGNORECASE,
)


def _ascii_fold(text: str) -> str:
    decoded = html.unescape(text or "")
    normalized = unicodedata.normalize("NFKD", decoded)
    return normalized.encode("ascii", "ignore").decode("ascii")


def _clean_segment_title(seg: str) -> str:
    text = re.sub(
        r"\s*[\(\[][^)\]]*(?:from|feat\.?|ft\.?|version|OST|soundtrack|special|remix|reprise|video|audio|lyrical|movie|extended)[^)\]]*[\)\]]",
        " ",
        seg,
        flags=re.IGNORECASE,
    )
    text = re.sub(r"\s*[\(\[].*?[\)\]]", " ", text)
    text = _INLINE_VIDEO_NOISE_RE.sub(" ", text)
    text = re.sub(r"\s*[-]+\s*", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def _title_search_candidates(raw: str) -> List[str]:
    """Return ordered clean song title candidates from YouTube/pipe-delimited titles."""
    folded = _ascii_fold(raw or "")
    raw_segments = [s.strip() for s in folded.split("|") if s.strip()]
    cleaned_segments = [_clean_segment_title(s) for s in raw_segments]
    cleaned_segments = [s for s in cleaned_segments if s]
    if not cleaned_segments:
        return []

    ordered: List[str] = []
    if len(raw_segments) >= 2:
        first_low = raw_segments[0].lower()
        second_low = raw_segments[1].lower()
        # Titles formatted "<Movie> Video Songs | <Song Title> Video Song | <Actor>" carry song name in seg[1]
        if any(k in first_low for k in ("video songs", "audio songs", "jukebox", "songs")) or any(
            k in second_low for k in ("video song", "lyrical", "full song")
        ):
            ordered.append(cleaned_segments[1])
    for cand in cleaned_segments[:2]:
        if cand not in ordered:
            ordered.append(cand)
    return ordered


def _clean_song_title(raw: str) -> str:
    cands = _title_search_candidates(raw)
    return cands[0] if cands else ""


def _clean_artist_name(raw: str) -> str:
    text = _ascii_fold(raw or "")
    text = re.sub(r"\s*-\s*topic\b", "", text, flags=re.IGNORECASE)
    first = re.split(r"[,&/]", text)[0]
    return re.sub(r"\s+", " ", first).strip()


def _tokenize_words(text: str, drop_noise: bool = True) -> List[str]:
    tokens = re.findall(r"[a-z0-9]+", _ascii_fold(text).lower())
    if drop_noise:
        filtered = [w for w in tokens if len(w) >= 2 and w not in _TITLE_NOISE_WORDS]
        if filtered:
            return filtered
    return [w for w in tokens if len(w) >= 2] or tokens


def _extract_requested_artist_groups(artist: str, raw_title: str) -> Tuple[List[Set[str]], bool]:
    """Parse requested artist groups + (feat. ...) credits, filtering out record-label channels."""
    combined_parts: List[str] = []
    if artist:
        combined_parts.append(_ascii_fold(artist))
    for m in re.finditer(r"[\(\[](?:feat\.?|ft\.?|with)\s+([^)\]]+)[\)\]]", _ascii_fold(raw_title), flags=re.IGNORECASE):
        combined_parts.append(m.group(1))

    groups: List[Set[str]] = []
    for block in combined_parts:
        for chunk in re.split(r"[,&/]|\b(?:feat\.?|ft\.?|vs\.?)\b", block, flags=re.IGNORECASE):
            cleaned = re.sub(r"\s*-\s*topic\b|\bvevo\b", "", chunk, flags=re.IGNORECASE).strip()
            low = re.sub(r"[^a-z0-9\s]+", " ", cleaned.lower()).strip()
            low = re.sub(r"\s+", " ", low)
            if not low or low in _GENERIC_CHANNEL_WORDS:
                continue
            toks = {w for w in low.split() if len(w) >= 2}
            if toks and toks not in groups:
                groups.append(toks)
    return groups, bool(groups)


def _extract_saavn_primary_artist_tokens(item: Dict[str, Any], is_sumit: bool) -> Set[str]:
    """Extract performing/primary artist tokens only (excluding lyricist/original credit spam in artists.all)."""
    names: List[str] = []
    if is_sumit:
        primary_list = ((item.get("artists") or {}).get("primary") or [])
        if isinstance(primary_list, list):
            for a in primary_list:
                if isinstance(a, dict) and a.get("name"):
                    names.append(str(a["name"]))
        if item.get("primaryArtists"):
            names.append(str(item["primaryArtists"]))
    else:
        for key in ("primary_artists", "singers", "music"):
            val = item.get(key)
            if isinstance(val, str) and val.strip():
                names.append(val)
        more = item.get("more_info") or {}
        if isinstance(more, dict):
            for key in ("singers", "music"):
                val = more.get(key)
                if isinstance(val, str) and val.strip():
                    names.append(val)
            amap = more.get("artistMap") or {}
            if isinstance(amap, dict):
                for a in (amap.get("primary_artists") or []):
                    if isinstance(a, dict) and a.get("name"):
                        names.append(str(a["name"]))
    tokens: Set[str] = set()
    for n in names:
        tokens.update(_tokenize_words(n, drop_noise=False))
    return tokens


def _phonetic_word(word: str) -> str:
    w = re.sub(r"(th|dh|bh|ph|kh|gh|jh)", lambda m: "f" if m.group(0) == "ph" else m.group(0)[0], word.lower())
    return re.sub(r"([a-z])\1+", r"\1", w)


def _score_saavn_candidate(
    item: Dict[str, Any],
    raw_title: str,
    clean_title: str,
    req_title_words: Set[str],
    req_artist_groups: List[Set[str]],
    is_sumit: bool,
) -> Optional[int]:
    """Strict title + primary artist + knockoff guard; returns None if candidate is a wrong song."""
    cand_raw = html.unescape(str(item.get("name" if is_sumit else "song") or "")).strip()
    if not cand_raw:
        return None

    req_raw_low = _ascii_fold(raw_title).lower()
    cand_lang = str(item.get("language") or "").strip().lower()
    cand_album = ""
    if is_sumit:
        alb = item.get("album") or {}
        cand_album = str(alb.get("name") or "") if isinstance(alb, dict) else str(alb or "")
    else:
        cand_album = str(item.get("album") or "")

    cand_artist_tokens = _extract_saavn_primary_artist_tokens(item, is_sumit=is_sumit)
    cand_meta_low = _ascii_fold(f"{cand_raw} {cand_album} {' '.join(cand_artist_tokens)}").lower()

    # 1. Reject instrumental / karaoke / cover / techno / slowed knockoffs not requested in track title
    if cand_lang == "instrumental" and not any(t in req_raw_low for t in ("instrumental", "piano", "karaoke", "bgm")):
        return None
    for tag in _KNOCKOFF_TAGS:
        if tag in cand_meta_low and tag not in req_raw_low:
            return None

    # Check if pipe-delimited title has an alternate segment matching candidate album (e.g., "<Movie> | <Song> | <Actor>")
    pipe_album_ok = False
    if "|" in raw_title and cand_album:
        alb_phon = {_phonetic_word(w) for w in _tokenize_words(cand_album, drop_noise=True)}
        for seg in _title_search_candidates(raw_title):
            if seg.lower() == clean_title.lower():
                continue
            seg_phon = {_phonetic_word(w) for w in _tokenize_words(seg, drop_noise=True)}
            if seg_phon and len(seg_phon & alb_phon) >= min(2, len(seg_phon)):
                pipe_album_ok = True
                break

    # 2. Strict title similarity check (phonetic handles Niluvaddam vs Niluvaddham cleanly)
    cand_clean = _clean_song_title(cand_raw)
    cand_words = set(_tokenize_words(cand_clean, drop_noise=True))
    req_phon = {_phonetic_word(w) for w in req_title_words}
    cand_phon = {_phonetic_word(w) for w in cand_words}
    if not req_phon:
        if _ascii_fold(cand_clean).lower() != _ascii_fold(clean_title).lower():
            return None
        overlap = 1
    else:
        overlap = len(req_phon & cand_phon)
        if pipe_album_ok and cand_phon and cand_phon <= req_phon and any(len(w) >= 5 for w in cand_phon):
            pass  # Confirmed by both movie album segment AND exact distinctive song root word
        elif len(req_phon) == 1:
            if cand_phon != req_phon:
                return None
        elif len(req_phon) == 2:
            if overlap < 2 or len(cand_phon - req_phon) > 1:
                return None
        else:
            min_req = max(2, math.ceil(len(req_phon) * 0.75))
            jaccard = overlap / max(1, len(req_phon | cand_phon))
            if overlap < min_req or jaccard < 0.5:
                return None

    # 3. Strict performing/primary artist match when real artist info exists
    artist_bonus = 0
    if req_artist_groups and cand_artist_tokens:
        matched_artist = False
        for grp in req_artist_groups:
            common = grp & cand_artist_tokens
            if not common:
                continue
            if len(grp) == 1 and common == grp:
                matched_artist = True
                artist_bonus += 6
                break
            if grp <= cand_artist_tokens or (
                len(common) >= 1 and any(len(w) >= 5 and w not in _COMMON_SURNAMES for w in common)
            ):
                matched_artist = True
                artist_bonus += 4 + len(common)
                break
        if not matched_artist:
            if pipe_album_ok:
                artist_bonus += 3
            else:
                return None
    elif req_artist_groups and not cand_artist_tokens:
        if len(req_phon) < 2 or (cand_phon != req_phon and not pipe_album_ok):
            return None
    else:
        if (len(req_phon) < 2 and not pipe_album_ok) or (cand_phon != req_phon and not pipe_album_ok):
            return None

    exact_title_bonus = 6 if cand_phon == req_phon else 0
    return overlap * 3 + exact_title_bonus + artist_bonus


def _decrypt_saavn_url(enc_url: str) -> str:
    if not enc_url:
        return ""
    try:
        try:
            from cryptography.hazmat.decrepit.ciphers import algorithms
        except ImportError:
            from cryptography.hazmat.primitives.ciphers import algorithms  # type: ignore
        from cryptography.hazmat.primitives import padding
        from cryptography.hazmat.primitives.ciphers import Cipher, modes

        raw = base64.b64decode(enc_url)
        cipher = Cipher(algorithms.TripleDES(b"38346591" * 3), modes.ECB())
        dec_ctx = cipher.decryptor()
        dec = dec_ctx.update(raw) + dec_ctx.finalize()
        unpadder = padding.PKCS7(64).unpadder()
        plain = (unpadder.update(dec) + unpadder.finalize()).decode("utf-8")
        return plain.replace("http://", "https://")
    except Exception:
        return ""


def _saavn_tiers_for_quality(quality: str = "auto") -> Tuple[Tuple[str, ...], Tuple[str, ...]]:
    if quality == "normal":
        return ("96kbps", "160kbps", "48kbps"), ("_96.", "_160.", "")
    # Deliver 320kbps high-audio first across auto, high, very-high, and lossless tiers
    return ("320kbps", "160kbps", "96kbps"), ("_320.", "_160.", "")
    return ("320kbps", "160kbps", "96kbps"), ("_320.", "_160.", "")


def _pick_saavn_download(downloads: List[Dict[str, Any]], duration_sec: int, quality: str = "auto") -> Optional[Dict[str, Any]]:
    saavn_tiers, _ = _saavn_tiers_for_quality(quality)
    for pref in saavn_tiers:
        hit = next((d.get("url") for d in downloads if isinstance(d, dict) and d.get("quality") == pref and d.get("url")), None)
        if hit:
            return {
                "url": str(hit).replace("http://", "https://"),
                "ext": "mp4",
                "duration": int(duration_sec or 180),
                "filesize": 0,
                "headers": {"User-Agent": "Mozilla/5.0"},
            }
    return None


def map_saavn_song(item: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    sid = str(item.get("id") or "").strip()
    title = html.unescape(str(item.get("name") or item.get("song") or "")).strip()
    if not sid or not title:
        return None

    downloads = item.get("downloadUrl") or []
    if not isinstance(downloads, list) or not any(isinstance(d, dict) and d.get("url") for d in downloads):
        return None

    vid = f"saavn-{sid}"
    duration_sec = int(item.get("duration") or 180)
    _saavn_download_cache[vid] = (
        time.time(),
        {"downloads": downloads, "duration": duration_sec, "title": title},
    )

    artists_raw = ((item.get("artists") or {}).get("primary") or [])
    artists: List[Dict[str, str]] = []
    if isinstance(artists_raw, list) and artists_raw:
        for a in artists_raw:
            aname = html.unescape(str(a.get("name") or "")).strip()
            if aname:
                aid = str(a.get("id") or f"saavn-art-{_stable_hash_int(aname)}")
                artists.append({"id": aid, "name": aname, "uri": f"spotify:artist:{aid}"})
    elif item.get("primaryArtists"):
        for aname in [x.strip() for x in html.unescape(str(item["primaryArtists"])).split(",") if x.strip()]:
            aid = f"saavn-art-{_stable_hash_int(aname)}"
            artists.append({"id": aid, "name": aname, "uri": f"spotify:artist:{aid}"})
    if not artists:
        artists = [{"id": "saavn-art-unknown", "name": "Unknown Artist", "uri": "spotify:artist:saavn-art-unknown"}]

    album_obj = item.get("album") or {}
    album_name = html.unescape(str(album_obj.get("name") if isinstance(album_obj, dict) else album_obj or title)).strip() or title
    album_id = str(album_obj.get("id") if isinstance(album_obj, dict) else "") or f"saavn-alb-{sid}"

    images_raw = item.get("image") or []
    thumb = ""
    if isinstance(images_raw, list) and images_raw:
        thumb = str(images_raw[-1].get("url") or images_raw[-1].get("link") or "").strip()
    elif isinstance(images_raw, str):
        thumb = images_raw.strip()

    language = str(item.get("language") or "").strip().lower()
    play_count = int(item.get("playCount") or (8000000 + _stable_hash_int(sid, 60000000)))
    genre = f"{language.title()} Web Hit" if language else "Web Catalog"

    return {
        "id": vid,
        "name": title,
        "uri": f"spotify:track:{vid}",
        "albumId": album_id,
        "albumName": album_name,
        "artists": artists,
        "duration_ms": max(30000, duration_sec * 1000),
        "explicit": bool(item.get("explicitContent", False)),
        "track_number": 1,
        "playCount": play_count,
        "images": [{"url": thumb, "width": 500, "height": 500}] if thumb else [],
        "accentColor": pick_accent(album_name or title),
        "previewUrl": f"/api/stream/{vid}",
        "releaseDate": str(item.get("year") or ""),
        "genre": genre,
        "language": language,
        "source": "saavn",
        "lyrics": [],
    }


async def search_jiosaavn_catalog(query: str, language: str = "", limit: int = 12) -> List[Dict[str, Any]]:
    clean_q = (query or "").strip()
    if not clean_q:
        return []
    client = _get_http_client()
    try:
        sr = await client.get(
            "https://saavn.sumit.co/api/search/songs",
            params={"query": clean_q, "limit": str(min(max(limit * 2, 10), 25))},
            timeout=5.0,
        )
        if sr.status_code != 200:
            return []
        raw_items = ((sr.json() or {}).get("data") or {}).get("results") or []
    except Exception:
        return []

    mapped = [t for t in (map_saavn_song(item) for item in raw_items) if t]
    lang_low = (language or "").strip().lower()
    if lang_low:
        lang_aliases = {
            "bollywood": "hindi",
            "tollywood": "telugu",
            "kollywood": "tamil",
        }
        target_lang = lang_aliases.get(lang_low, lang_low)
        exact = [t for t in mapped if (t.get("language") or "") == target_lang]
        # Exclude tracks explicitly tagged with a different language when user asked for a specific language
        untagged = [t for t in mapped if not t.get("language")]
        mapped = exact + untagged
    return mapped[:limit]


async def _resolve_saavn_by_id(raw_id: str, quality: str = "auto") -> Optional[Dict[str, Any]]:
    vid = f"saavn-{raw_id}"
    cached_entry = _saavn_download_cache.get(vid)
    if cached_entry and time.time() - cached_entry[0] < 7200:
        picked = _pick_saavn_download(cached_entry[1].get("downloads") or [], int(cached_entry[1].get("duration") or 180), quality)
        if picked:
            return picked

    client = _get_http_client()
    try:
        sr = await client.get(f"https://saavn.sumit.co/api/songs/{raw_id}", timeout=5.0)
        if sr.status_code == 200:
            items = (sr.json() or {}).get("data") or []
            if items and isinstance(items[0], dict):
                item = items[0]
                duration_sec = int(item.get("duration") or 180)
                downloads = item.get("downloadUrl") or []
                _saavn_download_cache[vid] = (time.time(), {"downloads": downloads, "duration": duration_sec, "title": item.get("name") or ""})
                return _pick_saavn_download(downloads, duration_sec, quality)
    except Exception:
        pass
    return None


async def search_itunes_web_seeds(query: str, country: str = "IN", limit: int = 8) -> List[Dict[str, str]]:
    """Query Apple iTunes web search API for curated mood/genre song leads to resolve to full audio."""
    clean_q = (query or "").strip()
    if not clean_q:
        return []
    client = _get_http_client()
    try:
        resp = await client.get(
            "https://itunes.apple.com/search",
            params={"term": clean_q, "country": country, "media": "music", "entity": "song", "limit": str(limit)},
            timeout=4.5,
        )
        if resp.status_code != 200:
            return []
        rows = (resp.json() or {}).get("results") or []
        out: List[Dict[str, str]] = []
        for row in rows:
            tname = str(row.get("trackName") or "").strip()
            aname = str(row.get("artistName") or "").strip()
            genre = str(row.get("primaryGenreName") or "").strip()
            if tname and aname:
                out.append({"title": tname, "artist": aname, "genre": genre})
        return out
    except Exception:
        return []


async def search_ytmusic_curated_playlists(playlist_queries: List[str], limit_playlists: int = 2, per_playlist: int = 10) -> List[Dict[str, Any]]:
    """Discover web-curated playlists on YouTube Music matching the mood/language and extract playable tracks."""
    clean_queries = [q.strip() for q in playlist_queries if q and q.strip()][:2]
    if not clean_queries:
        return []

    def _run() -> List[Dict[str, Any]]:
        collected: List[Dict[str, Any]] = []
        seen_pids: Set[str] = set()
        for pq in clean_queries:
            try:
                pl_hits = ytmusic.search(pq, filter="playlists", limit=4)
            except Exception:
                continue
            picked_for_q = 0
            for pl in pl_hits:
                bid = str(pl.get("browseId") or "").strip()
                if not bid:
                    continue
                pid = bid[2:] if bid.startswith("VL") else bid
                if pid in seen_pids:
                    continue
                seen_pids.add(pid)
                pl_title = str(pl.get("title") or "Curated Web Playlist").strip()
                try:
                    detail = ytmusic.get_playlist(pid, limit=per_playlist)
                except Exception:
                    continue
                for item in (detail.get("tracks") or [])[:per_playlist]:
                    mapped = map_yt_song(item)
                    if mapped:
                        mapped["curatedPlaylist"] = pl_title
                        collected.append(mapped)
                picked_for_q += 1
                if picked_for_q >= limit_playlists:
                    break
        return collected

    try:
        return await asyncio.wait_for(asyncio.to_thread(_run), timeout=14.0)
    except Exception:
        return []


async def discover_web_music(
    song_queries: List[str],
    playlist_queries: Optional[List[str]] = None,
    requested_langs: Optional[List[str]] = None,
    seed_queries: Optional[List[str]] = None,
    limit: int = 24,
) -> List[Dict[str, Any]]:
    """Multi-source parallel web music discovery (JioSaavn Web + YouTube Music Songs & Web Playlists + iTunes Seed Resolution)."""
    clean_song_qs = [q.strip() for q in dict.fromkeys(song_queries) if q and q.strip()][:3]
    clean_pl_qs = [q.strip() for q in dict.fromkeys(playlist_queries or []) if q and q.strip()][:2]
    clean_seeds = [s.strip() for s in dict.fromkeys(seed_queries or []) if s and s.strip()][:6]
    langs = [l.strip().lower() for l in (requested_langs or []) if l and l.strip()]
    primary_lang = langs[0] if langs else ""

    cache_key = f"{'|'.join(clean_song_qs)}::{'|'.join(clean_pl_qs)}::{primary_lang}::{'|'.join(clean_seeds)}"
    now = time.time()
    if cache_key in _web_search_cache and now - _web_search_cache[cache_key][0] < 480:
        return _web_search_cache[cache_key][1][:limit]

    async def _yt_multi_songs() -> List[Dict[str, Any]]:
        if not clean_song_qs:
            return []

        def _fetch() -> List[Dict[str, Any]]:
            out: List[Dict[str, Any]] = []
            for sq in clean_song_qs:
                try:
                    hits = ytmusic.search(sq, filter="songs", limit=10)
                    for item in hits:
                        mapped = map_yt_song(item)
                        if mapped:
                            out.append(mapped)
                except Exception:
                    continue
            return out

        try:
            return await asyncio.wait_for(asyncio.to_thread(_fetch), timeout=14.0)
        except Exception:
            return []

    async def _resolve_seed(seed_q: str) -> Optional[Dict[str, Any]]:
        saavn_hits = await search_jiosaavn_catalog(seed_q, language=primary_lang, limit=2)
        if saavn_hits:
            return saavn_hits[0]
        try:
            yt_hits = await asyncio.wait_for(
                asyncio.to_thread(lambda: ytmusic.search(seed_q, filter="songs", limit=2)),
                timeout=8.0,
            )
            for item in yt_hits:
                mapped = map_yt_song(item)
                if mapped:
                    return mapped
        except Exception:
            pass
        return None

    tasks: List[Any] = []
    for seed in clean_seeds:
        tasks.append(_resolve_seed(seed))
    for sq in clean_song_qs[:2]:
        tasks.append(search_jiosaavn_catalog(sq, language=primary_lang, limit=10))
    if clean_pl_qs:
        tasks.append(search_ytmusic_curated_playlists(clean_pl_qs, limit_playlists=1, per_playlist=10))
    if not clean_seeds and clean_song_qs:
        # Also pull iTunes web chart leads and resolve top 4 when explicit seeds weren't supplied
        itunes_country = "IN" if primary_lang in ("telugu", "hindi", "tamil", "punjabi", "kannada", "malayalam", "bollywood", "tollywood", "kollywood") else "US"
        tasks.append(search_itunes_web_seeds(clean_song_qs[0], country=itunes_country, limit=5))
    tasks.append(_yt_multi_songs())

    results = await asyncio.gather(*tasks, return_exceptions=True)

    discovered: List[Dict[str, Any]] = []
    seen_ids: Set[str] = set()
    seen_signatures: Set[str] = set()
    extra_seed_Followups: List[str] = []
    wants_long_mix = any(k in " ".join(clean_song_qs).lower() for k in ("mashup", "nonstop", "non-stop", "jukebox", "lofi", "study"))

    def _is_low_quality_compilation(trk: Dict[str, Any]) -> bool:
        if wants_long_mix:
            return False
        if int(trk.get("duration_ms") or 0) > 480000:  # > 8 mins is almost always a megamix/jukebox
            return True
        name_low = str(trk.get("name") or "").lower()
        return any(
            spam in name_low
            for spam in ("non-stop", "non stop", "nonstop", "mashup", "megamix", "jukebox", "1 hour", "30 min", "background music", "royalty free")
        )

    def _add_track(trk: Dict[str, Any]) -> None:
        tid = str(trk.get("id") or "").strip()
        if not tid or tid in seen_ids or _is_low_quality_compilation(trk):
            return
        norm_title = re.sub(r"[^a-z0-9]+", "", _clean_song_title(trk.get("name") or "").lower())
        first_artist = re.sub(r"[^a-z0-9]+", "", ((trk.get("artists") or [{}])[0].get("name") or "").lower()[:12])
        sig = f"{norm_title}:{first_artist}"
        if norm_title and sig in seen_signatures:
            return
        seen_ids.add(tid)
        if norm_title:
            seen_signatures.add(sig)
        discovered.append(trk)

    for res in results:
        if isinstance(res, list):
            for entry in res:
                if isinstance(entry, dict) and entry.get("id"):
                    _add_track(entry)
                elif isinstance(entry, dict) and entry.get("title") and entry.get("artist"):
                    extra_seed_Followups.append(f"{entry['title']} {entry['artist']}")
        elif isinstance(res, dict) and res.get("id"):
            _add_track(res)

    if extra_seed_Followups and len(discovered) < limit:
        resolved_extra = await asyncio.gather(
            *[_resolve_seed(s) for s in extra_seed_Followups[:4]],
            return_exceptions=True,
        )
        for item in resolved_extra:
            if isinstance(item, dict) and item.get("id"):
                _add_track(item)

    _web_search_cache[cache_key] = (now, discovered[:limit])
    return discovered[:limit]


async def _resolve_jiosaavn(title: str, artist: str, quality: str = "auto") -> Optional[Dict[str, Any]]:
    title_candidates = _title_search_candidates(title)
    if not title_candidates:
        return None
    clean_artist = _clean_artist_name(artist)
    queries: List[str] = []
    for cand_t in title_candidates:
        for q in (f"{cand_t} {clean_artist}".strip(), cand_t):
            if q and q not in queries:
                queries.append(q)

    req_artist_groups, _ = _extract_requested_artist_groups(artist, title)
    saavn_tiers, saavn_suffixes = _saavn_tiers_for_quality(quality)

    def _best_score(item: Dict[str, Any], is_sumit: bool) -> Optional[int]:
        scores = [
            _score_saavn_candidate(item, title, ct, set(_tokenize_words(ct, drop_noise=True)), req_artist_groups, is_sumit=is_sumit)
            for ct in title_candidates
        ]
        valid = [s for s in scores if s is not None]
        return max(valid) if valid else None

    client = _get_http_client()
    # 1. Try Cloudflare-fronted Saavn API first (works cleanly from Render US without India geo-blocking)
    for q in queries:
        try:
            sr = await client.get(
                "https://saavn.sumit.co/api/search/songs",
                params={"query": q, "limit": "6"},
                timeout=4.5,
            )
            if sr.status_code == 200:
                sdata = (sr.json().get("data") or {}).get("results") or []
                scored = []
                for item in sdata:
                    sc = _best_score(item, is_sumit=True)
                    if sc is not None:
                        scored.append((sc, item))
                if scored:
                    scored.sort(key=lambda pair: pair[0], reverse=True)
                    best = scored[0][1]
                    downloads = best.get("downloadUrl") or []
                    for pref in saavn_tiers:
                        hit = next((d.get("url") for d in downloads if d.get("quality") == pref and d.get("url")), None)
                        if hit:
                            return {
                                "url": hit,
                                "ext": "mp4",
                                "duration": int(best.get("duration") or 180),
                                "filesize": 0,
                                "headers": {"User-Agent": "Mozilla/5.0"},
                            }
        except Exception:
            continue

    # 2. Direct JioSaavn encrypted full-song endpoint fallback
    for q in queries:
        try:
            r = await client.get(
                "https://www.jiosaavn.com/api.php",
                params={
                    "__call": "search.getResults",
                    "_format": "json",
                    "_marker": "0",
                    "cc": "in",
                    "n": "6",
                    "q": q,
                },
                timeout=5.5,
            )
            if r.status_code != 200:
                continue
            results = r.json().get("results") or []
            scored_direct = []
            for item in results:
                sc = _best_score(item, is_sumit=False)
                if sc is not None:
                    scored_direct.append((sc, item))
            if not scored_direct:
                continue
            scored_direct.sort(key=lambda pair: pair[0], reverse=True)
            best = scored_direct[0][1]

            base_url = _decrypt_saavn_url(best.get("encrypted_media_url") or "")
            candidates: List[str] = []
            if base_url:
                if "_96." in base_url:
                    candidates.extend([base_url.replace("_96.", s) if s else base_url for s in saavn_suffixes])
                else:
                    candidates.append(base_url)

            for cand_url in candidates:
                try:
                    head = await client.head(cand_url, timeout=3.5)
                    if head.status_code == 200:
                        return {
                            "url": cand_url,
                            "ext": "mp4",
                            "duration": int(best.get("duration") or 180),
                            "filesize": int(head.headers.get("content-length") or 0),
                            "headers": {"User-Agent": "Mozilla/5.0"},
                        }
                except Exception:
                    continue
        except Exception:
            continue
    return None


async def resolve_stream_info(
    video_id: str,
    force_refresh: bool = False,
    title: str = "",
    artist: str = "",
    quality: str = "auto",
    allow_ytdlp: bool = True,
) -> Optional[Dict[str, Any]]:
    cache_key = f"{video_id}:{quality}"
    now = time.time()
    if not force_refresh and cache_key in _stream_cache:
        ts, cached = _stream_cache[cache_key]
        if now - ts < 5400:  # 90-min TTL
            return cached

    if len(_stream_locks) > 256:
        for k in [k for k, lk in _stream_locks.items() if not lk.locked() and k != cache_key]:
            _stream_locks.pop(k, None)

    lock = _stream_locks.setdefault(cache_key, asyncio.Lock())
    async with lock:
        now = time.time()
        if not force_refresh and cache_key in _stream_cache:
            ts, cached = _stream_cache[cache_key]
            if now - ts < 5400:
                return cached

        if video_id.startswith("saavn-"):
            saavn_direct = await _resolve_saavn_by_id(video_id[6:], quality=quality)
            if not saavn_direct and (title or "").strip():
                saavn_direct = await _resolve_jiosaavn(title.strip(), (artist or "").strip(), quality=quality)
            if saavn_direct:
                _last_stream_errors.pop(video_id, None)
                _stream_cache[cache_key] = (time.time(), saavn_direct)
                return saavn_direct
            return None

        yt_cookies = os.getenv("YT_COOKIES", "").strip()
        is_cloud = bool(os.getenv("RENDER") or os.getenv("RENDER_SERVICE_ID") or os.getenv("PORT") in ("10000", "7860"))
        enable_ytdlp = allow_ytdlp and (bool(yt_cookies) or os.getenv("VERVE_ENABLE_YTDLP") == "1" or not is_cloud)

        async def _try_ytdlp(cloud_clients_only: bool = False) -> Optional[Dict[str, Any]]:
            fmt = (
                "bestaudio[abr<=112]/bestaudio/best"
                if quality == "normal"
                else "bestaudio[abr<=192]/bestaudio/best"
                if quality == "high"
                else "bestaudio[ext=flac]/bestaudio[ext=alac]/bestaudio[abr>=256]/bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best"
            )

            def _extract_yt():
                base_opts: Dict[str, Any] = {
                    "format": fmt if not cloud_clients_only else "bestaudio/best",
                    "quiet": True,
                    "no_warnings": True,
                    "skip_download": True,
                    "noplaylist": True,
                    "socket_timeout": 8 if cloud_clients_only else 10,
                    "youtube_include_dash_manifest": False,
                    "youtube_include_hls_manifest": False,
                }
                if cloud_clients_only:
                    base_opts["extractor_args"] = {"youtube": {"player_client": ["android_vr", "tv_embedded"]}}
                if yt_cookies:
                    cookie_file = os.path.join(tempfile.gettempdir(), "yt_cookies.txt")
                    if os.path.exists(yt_cookies):
                        cookie_file = yt_cookies
                    else:
                        try:
                            decoded = base64.b64decode(yt_cookies).decode("utf-8")
                            with open(cookie_file, "w", encoding="utf-8") as cf:
                                cf.write(decoded if ("# Netscape" in decoded or "\t" in decoded) else yt_cookies)
                        except Exception:
                            with open(cookie_file, "w", encoding="utf-8") as cf:
                                cf.write(yt_cookies)
                    base_opts["cookiefile"] = cookie_file

                with yt_dlp.YoutubeDL(base_opts) as ydl:
                    info = ydl.extract_info(f"https://www.youtube.com/watch?v={video_id}", download=False)
                    if info and info.get("url"):
                        return {
                            "url": info["url"],
                            "ext": info.get("ext", "m4a"),
                            "duration": info.get("duration", 0),
                            "filesize": info.get("filesize") or info.get("filesize_approx") or 0,
                            "headers": info.get("http_headers") or {},
                        }
                raise RuntimeError("yt-dlp returned no stream url")

            try:
                async with _extract_sem:
                    data = await asyncio.wait_for(asyncio.to_thread(_extract_yt), timeout=12.0 if cloud_clients_only else 20.0)
                _last_stream_errors.pop(video_id, None)
                _stream_cache[cache_key] = (time.time(), data)
                return data
            except Exception as exc:
                _last_stream_errors[video_id] = str(exc)[:300]
                return None

        if enable_ytdlp:
            yt_data = await _try_ytdlp(cloud_clients_only=False)
            if yt_data:
                return yt_data

        track_title = (title or "").strip()
        track_artist = (artist or "").strip()
        if not track_title:
            try:
                def _song_meta():
                    info = ytmusic.get_song(video_id)
                    vd = (info or {}).get("videoDetails") or {}
                    raw_author = re.sub(r"\s*-\s*topic$", "", (vd.get("author") or "").strip(), flags=re.IGNORECASE)
                    return (vd.get("title") or "").strip(), raw_author

                track_title, track_artist = await asyncio.wait_for(asyncio.to_thread(_song_meta), timeout=10.0)
            except Exception:
                pass

        if track_title:
            saavn_data = await _resolve_jiosaavn(track_title, track_artist, quality=quality)
            if saavn_data:
                _last_stream_errors.pop(video_id, None)
                _stream_cache[cache_key] = (time.time(), saavn_data)
                return saavn_data

        # On cloud hosts without cookies, try mobile/TV YouTube clients when JioSaavn lacks the exact song
        if not enable_ytdlp and allow_ytdlp:
            yt_fallback = await _try_ytdlp(cloud_clients_only=True)
            if yt_fallback:
                return yt_fallback

        return None


def schedule_prefetch(video_ids: List[str]) -> None:
    is_cloud = bool(os.getenv("RENDER") or os.getenv("RENDER_SERVICE_ID") or os.getenv("PORT") in ("10000", "7860"))
    if is_cloud and os.getenv("VERVE_ENABLE_PREFETCH") != "1":
        return

    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return

    async def _worker(vid: str) -> None:
        try:
            if vid and not vid.startswith("trk-"):
                await resolve_stream_info(vid)
        except Exception:
            pass

    for vid in video_ids[:4]:
        if vid and not vid.startswith("trk-") and f"{vid}:auto" not in _stream_cache:
            task = loop.create_task(_worker(vid))
            _prefetch_tasks.add(task)
            task.add_done_callback(_prefetch_tasks.discard)
