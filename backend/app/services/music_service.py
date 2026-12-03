import asyncio
import base64
import hashlib
import html
import os
import re
import tempfile
import time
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
_home_cache: Optional[Tuple[float, Dict[str, Any]]] = None
_stream_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_stream_locks: Dict[str, asyncio.Lock] = {}
_lyrics_cache: Dict[str, List[Dict[str, Any]]] = {}
_extract_sem = asyncio.Semaphore(4)
_prefetch_tasks: Set[asyncio.Task[Any]] = set()
_http_client: Optional[httpx.AsyncClient] = None


def _get_http_client() -> httpx.AsyncClient:
    global _http_client
    if _http_client is None or _http_client.is_closed:
        _http_client = httpx.AsyncClient(
            timeout=httpx.Timeout(connect=5.0, read=8.0, write=5.0, pool=5.0),
            follow_redirects=True,
            limits=httpx.Limits(max_connections=30, max_keepalive_connections=15),
        )
    return _http_client


async def close_http_clients() -> None:
    global _http_client
    for task in list(_prefetch_tasks):
        task.cancel()
    _prefetch_tasks.clear()
    if _http_client is not None and not _http_client.is_closed:
        await _http_client.aclose()
    _http_client = None


def invalidate_stream_cache(video_id: str, quality: str = "auto") -> None:
    _stream_cache.pop(f"{video_id}:{quality}", None)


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

    songs_raw, albums_raw, artists_raw, playlists_raw = await asyncio.wait_for(asyncio.to_thread(_run), timeout=15.0)

    tracks = [t for t in (map_yt_song(x) for x in songs_raw) if t]
    albums = [a for a in (map_yt_album(x) for x in albums_raw) if a]
    artists = [a for a in (map_yt_artist(x) for x in artists_raw) if a]
    playlists = [p for p in (map_yt_playlist(x) for x in playlists_raw) if p]

    payload = {
        "tracks": tracks,
        "albums": albums,
        "artists": artists,
        "playlists": playlists,
    }
    _search_cache[key] = (now, payload)
    # Pre-warm top 4 search results in background for near-instant Play
    schedule_prefetch([t["id"] for t in tracks[:4]])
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
        "teluguLatest": [t for t in (map_yt_song(x) for x in telugu) if t],
        "hindiLatest": [t for t in (map_yt_song(x) for x in hindi) if t],
        "tamilLatest": [t for t in (map_yt_song(x) for x in tamil) if t],
        "globalHits": [t for t in (map_yt_song(x) for x in global_pop) if t],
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
    if not parsed:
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


def _clean_song_title(raw: str) -> str:
    text = html.unescape(raw or "")
    text = re.sub(r"\s*[\(\[][^)\]]*(?:from|feat\.?|ft\.?|version|OST|soundtrack|special|remix|reprise|video|audio|lyrical)[^)\]]*[\)\]]", " ", text, flags=re.IGNORECASE)
    text = re.sub(r"\s*[\(\[].*?[\)\]]", " ", text)
    if "|" in text:
        text = text.split("|", 1)[0]
    text = re.sub(r"\s*[-]+\s*", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def _clean_artist_name(raw: str) -> str:
    text = html.unescape(raw or "")
    first = re.split(r"[,&/]", text)[0]
    return re.sub(r"\s+", " ", first).strip()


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


async def _resolve_jiosaavn(title: str, artist: str, quality: str = "auto") -> Optional[Dict[str, Any]]:
    clean_title = _clean_song_title(title)
    clean_artist = _clean_artist_name(artist)
    queries = []
    for q in (f"{clean_title} {clean_artist}".strip(), clean_title):
        if q and q not in queries:
            queries.append(q)
    if not queries:
        return None

    title_words = {w for w in re.findall(r"[a-z0-9]+", clean_title.lower()) if len(w) >= 2}
    if quality == "normal":
        saavn_tiers = ("96kbps", "160kbps", "48kbps")
        saavn_suffixes = ("_96.", "_160.", "")
    elif quality == "high":
        saavn_tiers = ("160kbps", "96kbps", "320kbps")
        saavn_suffixes = ("_160.", "_96.", "_320.")
    else:
        saavn_tiers = ("320kbps", "160kbps", "96kbps")
        saavn_suffixes = ("_320.", "_160.", "")

    client = _get_http_client()
    # 1. Try Cloudflare-fronted Saavn API first (works cleanly from Render US without India geo-blocking)
    for q in queries:
        try:
            sr = await client.get(
                "https://saavn.sumit.co/api/search/songs",
                params={"query": q, "limit": "5"},
                timeout=4.5,
            )
            if sr.status_code == 200:
                sdata = (sr.json().get("data") or {}).get("results") or []
                if sdata:
                    def _score_sumit(item: Dict[str, Any]) -> int:
                        cand = html.unescape(item.get("name") or "").lower()
                        cand_words = set(re.findall(r"[a-z0-9]+", cand))
                        overlap = len(title_words & cand_words)
                        exact = 5 if cand == clean_title.lower() else 0
                        return overlap * 2 + exact

                    best = sorted(sdata, key=_score_sumit, reverse=True)[0]
                    min_req = max(1, (len(title_words) + 1) // 2) if title_words else 0
                    cand_words = set(re.findall(r"[a-z0-9]+", html.unescape(best.get("name") or "").lower()))
                    if len(title_words & cand_words) >= min_req:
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
                    "n": "5",
                    "q": q,
                },
                timeout=5.5,
            )
            if r.status_code != 200:
                continue
            results = r.json().get("results") or []
            if not results:
                continue

            def _score(item: Dict[str, Any]) -> int:
                cand = html.unescape(item.get("song") or "").lower()
                cand_words = set(re.findall(r"[a-z0-9]+", cand))
                overlap = len(title_words & cand_words)
                exact = 5 if cand == clean_title.lower() else 0
                return overlap * 2 + exact

            ranked = sorted(results, key=_score, reverse=True)
            best = ranked[0]
            if title_words and _score(best) == 0:
                continue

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

        yt_cookies = os.getenv("YT_COOKIES", "").strip()
        is_cloud = bool(os.getenv("RENDER") or os.getenv("RENDER_SERVICE_ID") or os.getenv("PORT") in ("10000", "7860"))
        enable_ytdlp = allow_ytdlp and (bool(yt_cookies) or os.getenv("VERVE_ENABLE_YTDLP") == "1" or not is_cloud)

        if enable_ytdlp:
            fmt = (
                "bestaudio[abr<=112]/bestaudio/best"
                if quality == "normal"
                else "bestaudio[abr<=192]/bestaudio/best"
                if quality == "high"
                else "bestaudio[ext=flac]/bestaudio[ext=alac]/bestaudio[abr>=256]/bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best"
            )

            def _extract_yt():
                base_opts: Dict[str, Any] = {
                    "format": fmt,
                    "quiet": True,
                    "no_warnings": True,
                    "skip_download": True,
                    "noplaylist": True,
                    "socket_timeout": 10,
                    "youtube_include_dash_manifest": False,
                    "youtube_include_hls_manifest": False,
                }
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
                    data = await asyncio.wait_for(asyncio.to_thread(_extract_yt), timeout=20.0)
                _last_stream_errors.pop(video_id, None)
                _stream_cache[cache_key] = (time.time(), data)
                return data
            except Exception as exc:
                _last_stream_errors[video_id] = str(exc)[:300]

        track_title = (title or "").strip()
        track_artist = (artist or "").strip()
        if not track_title:
            try:
                def _song_meta():
                    info = ytmusic.get_song(video_id)
                    vd = (info or {}).get("videoDetails") or {}
                    return (vd.get("title") or "").strip(), (vd.get("author") or "").strip()

                track_title, track_artist = await asyncio.wait_for(asyncio.to_thread(_song_meta), timeout=10.0)
            except Exception:
                pass

        if track_title:
            saavn_data = await _resolve_jiosaavn(track_title, track_artist, quality=quality)
            if saavn_data:
                _last_stream_errors.pop(video_id, None)
                _stream_cache[cache_key] = (time.time(), saavn_data)
                return saavn_data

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
