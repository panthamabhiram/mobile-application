"""Dual-mode persistence layer: Supabase PostgreSQL (via DATABASE_URL) with automatic SQLite fallback."""

import json
import os
import sqlite3
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

try:
    import psycopg2
    import psycopg2.extras
    import psycopg2.pool
except Exception:
    psycopg2 = None  # type: ignore[assignment]

DB_PATH = Path(__file__).resolve().parent.parent / "spotify_re.db"
_pg_pool: Any = None
_pg_failed = False


def _get_database_url() -> str:
    return (
        os.getenv("DATABASE_URL")
        or os.getenv("SUPABASE_DB_URL")
        or os.getenv("POSTGRES_URL")
        or ""
    ).strip()


def is_postgres() -> bool:
    return bool(_get_database_url() and psycopg2 is not None and not _pg_failed)


def storage_backend() -> str:
    return "postgres" if is_postgres() else "sqlite"


def _init_pg_pool() -> Any:
    global _pg_pool, _pg_failed
    if _pg_pool is not None:
        return _pg_pool
    url = _get_database_url()
    if not url or psycopg2 is None:
        return None
    try:
        ssl_kwargs: Dict[str, Any] = {} if "sslmode=" in url else {"sslmode": "require"}
        _pg_pool = psycopg2.pool.ThreadedConnectionPool(1, 8, dsn=url, connect_timeout=6, **ssl_kwargs)
        return _pg_pool
    except Exception as exc:
        print(f"[verve-db] PostgreSQL connection failed, falling back to SQLite: {exc}")
        _pg_failed = True
        return None


class _CompatConn:
    """Normalizes sqlite3 and psycopg2 connection interfaces cleanly."""

    def __init__(self, raw: Any, pg: bool, pool: Any = None) -> None:
        self._raw = raw
        self._pg = pg
        self._pool = pool

    def execute(self, sql: str, params: tuple = ()) -> Any:
        if not self._pg:
            return self._raw.execute(sql, params)
        pg_sql = sql.replace("?", "%s")
        cur = self._raw.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        cur.execute(pg_sql, params)
        return cur

    def commit(self) -> None:
        self._raw.commit()

    def rollback(self) -> None:
        self._raw.rollback()

    def close(self) -> None:
        if self._pg and self._pool is not None:
            try:
                self._raw.rollback()
            except Exception:
                pass
            self._pool.putconn(self._raw)
        else:
            self._raw.close()


def get_conn() -> _CompatConn:
    if is_postgres():
        pool = _init_pg_pool()
        if pool is not None:
            return _CompatConn(pool.getconn(), pg=True, pool=pool)

    conn = sqlite3.connect(str(DB_PATH), timeout=15.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout = 15000")
    return _CompatConn(conn, pg=False)


def init_db() -> None:
    """Create tables cleanly in PostgreSQL (if configured) or SQLite."""
    global _pg_failed
    id_col = "BIGSERIAL PRIMARY KEY" if is_postgres() else "INTEGER PRIMARY KEY AUTOINCREMENT"
    statements = [
        """
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            username TEXT UNIQUE,
            phone TEXT UNIQUE,
            email TEXT UNIQUE,
            password_hash TEXT,
            display_name TEXT,
            provider TEXT DEFAULT 'local',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS otp_codes (
            phone TEXT PRIMARY KEY,
            code TEXT NOT NULL,
            expires_at BIGINT NOT NULL
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS entities (
            kind TEXT NOT NULL,
            id TEXT NOT NULL,
            payload TEXT NOT NULL,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (kind, id)
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS user_likes (
            user_id TEXT NOT NULL,
            track_id TEXT NOT NULL,
            added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, track_id)
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS user_saved_albums (
            user_id TEXT NOT NULL,
            album_id TEXT NOT NULL,
            added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, album_id)
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS user_followed_artists (
            user_id TEXT NOT NULL,
            artist_id TEXT NOT NULL,
            added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, artist_id)
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS playlists_v2 (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            name TEXT NOT NULL,
            description TEXT DEFAULT '',
            accent_color TEXT DEFAULT '#10b981',
            image_url TEXT DEFAULT '',
            track_ids TEXT DEFAULT '[]',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS user_recent_searches (
            user_id TEXT NOT NULL,
            query TEXT NOT NULL,
            searched_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, query)
        )
        """,
        f"""
        CREATE TABLE IF NOT EXISTS listening_history (
            id {id_col},
            user_id TEXT NOT NULL,
            track_id TEXT NOT NULL,
            title TEXT NOT NULL,
            artists TEXT DEFAULT '',
            album TEXT DEFAULT '',
            image_url TEXT DEFAULT '',
            accent_color TEXT DEFAULT '#10b981',
            duration_ms BIGINT DEFAULT 0,
            ms_played BIGINT DEFAULT 0,
            skipped INTEGER DEFAULT 0,
            played_at BIGINT NOT NULL
        )
        """,
        "CREATE INDEX IF NOT EXISTS idx_lh_user_time ON listening_history (user_id, played_at DESC)",
        "CREATE INDEX IF NOT EXISTS idx_lh_user_title ON listening_history (user_id, title)",
        """
        CREATE TABLE IF NOT EXISTS track_vectors (
            track_id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            artists TEXT DEFAULT '',
            metadata_text TEXT DEFAULT '',
            embedding_json TEXT NOT NULL,
            payload TEXT NOT NULL,
            updated_at BIGINT NOT NULL
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS oauth_connections (
            user_id TEXT NOT NULL,
            provider TEXT NOT NULL,
            display_name TEXT DEFAULT '',
            avatar_url TEXT DEFAULT '',
            access_token TEXT NOT NULL,
            refresh_token TEXT DEFAULT '',
            client_id TEXT DEFAULT '',
            expires_at BIGINT DEFAULT 0,
            updated_at BIGINT NOT NULL,
            PRIMARY KEY (user_id, provider)
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS sync_sources (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            provider TEXT NOT NULL,
            source_label TEXT NOT NULL,
            source_url TEXT DEFAULT '',
            target_kind TEXT DEFAULT 'liked',
            target_playlist_id TEXT DEFAULT '',
            last_track_count INTEGER DEFAULT 0,
            last_synced_at BIGINT NOT NULL
        )
        """,
    ]

    conn = None
    try:
        conn = get_conn()
        for stmt in statements:
            conn.execute(stmt)
        demo_track_ids = tuple(f"trk-{i}" for i in range(1, 19))
        demo_album_ids = tuple(f"alb-{i}" for i in range(1, 7))
        demo_artist_ids = tuple(f"art-{i}" for i in range(1, 7))
        demo_pl_ids = (
            "pl-todays-top-hits",
            "pl-midnight-synthwave",
            "pl-lofi-focus",
            "pl-club-pulse",
            "pl-discover-weekly",
            "pl-late-night-jazz",
        )
        all_demo_ids = demo_track_ids + demo_album_ids + demo_artist_ids + demo_pl_ids
        placeholders = ",".join("?" for _ in all_demo_ids)
        conn.execute(f"DELETE FROM entities WHERE id IN ({placeholders})", all_demo_ids)
        t_ph = ",".join("?" for _ in demo_track_ids)
        conn.execute(f"DELETE FROM user_likes WHERE track_id IN ({t_ph})", demo_track_ids)
        conn.execute(f"DELETE FROM listening_history WHERE track_id IN ({t_ph})", demo_track_ids)
        conn.execute(f"DELETE FROM track_vectors WHERE track_id IN ({t_ph})", demo_track_ids)
        a_ph = ",".join("?" for _ in demo_album_ids)
        conn.execute(f"DELETE FROM user_saved_albums WHERE album_id IN ({a_ph})", demo_album_ids)
        r_ph = ",".join("?" for _ in demo_artist_ids)
        conn.execute(f"DELETE FROM user_followed_artists WHERE artist_id IN ({r_ph})", demo_artist_ids)
        p_ph = ",".join("?" for _ in demo_pl_ids)
        conn.execute(f"DELETE FROM playlists_v2 WHERE id IN ({p_ph})", demo_pl_ids)
        conn.commit()
        if not conn._pg:
            for legacy_tbl, legacy_col, legacy_vals in (
                ("user_playlists", "id", demo_pl_ids),
                ("likes", "track_id", demo_track_ids),
                ("saved_albums", "album_id", demo_album_ids),
                ("followed_artists", "artist_id", demo_artist_ids),
            ):
                try:
                    l_ph = ",".join("?" for _ in legacy_vals)
                    conn.execute(f"DELETE FROM {legacy_tbl} WHERE {legacy_col} IN ({l_ph})", legacy_vals)
                    conn.commit()
                except Exception:
                    conn.rollback()
    except Exception as exc:
        if is_postgres():
            print(f"[verve-db] PostgreSQL init error, retrying with SQLite fallback: {exc}")
            _pg_failed = True
            init_db()
        else:
            raise
    finally:
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass


# ---------------- Users & OTP ----------------

def get_user_by_username(username: str) -> Optional[Dict[str, Any]]:
    conn = get_conn()
    row = conn.execute("SELECT * FROM users WHERE lower(username) = lower(?)", (username.strip(),)).fetchone()
    conn.close()
    return dict(row) if row else None


def get_user_by_phone(phone: str) -> Optional[Dict[str, Any]]:
    conn = get_conn()
    row = conn.execute("SELECT * FROM users WHERE phone = ?", (phone.strip(),)).fetchone()
    conn.close()
    return dict(row) if row else None


def get_user_by_id(user_id: str) -> Optional[Dict[str, Any]]:
    conn = get_conn()
    row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    conn.close()
    return dict(row) if row else None


def create_user(
    username: Optional[str],
    password_hash: Optional[str],
    phone: Optional[str] = None,
    display_name: Optional[str] = None,
    provider: str = "local",
) -> Dict[str, Any]:
    uid = f"usr-{uuid.uuid4().hex[:12]}"
    disp = display_name or username or phone or "Listener"
    conn = get_conn()
    conn.execute(
        "INSERT INTO users (id, username, phone, password_hash, display_name, provider) VALUES (?, ?, ?, ?, ?, ?)",
        (uid, username, phone, password_hash, disp, provider),
    )
    conn.commit()
    conn.close()
    return {"id": uid, "username": username, "phone": phone, "display_name": disp, "provider": provider}


def store_otp(phone: str, code: str, ttl_seconds: int = 300) -> None:
    exp = int(time.time()) + ttl_seconds
    conn = get_conn()
    conn.execute(
        """
        INSERT INTO otp_codes (phone, code, expires_at) VALUES (?, ?, ?)
        ON CONFLICT (phone) DO UPDATE SET code = EXCLUDED.code, expires_at = EXCLUDED.expires_at
        """,
        (phone.strip(), code, exp),
    )
    conn.commit()
    conn.close()


def verify_otp(phone: str, code: str) -> bool:
    conn = get_conn()
    row = conn.execute("SELECT code, expires_at FROM otp_codes WHERE phone = ?", (phone.strip(),)).fetchone()
    if not row:
        conn.close()
        return False
    valid = row["code"] == code.strip() and int(row["expires_at"]) >= int(time.time())
    if valid:
        conn.execute("DELETE FROM otp_codes WHERE phone = ?", (phone.strip(),))
        conn.commit()
    conn.close()
    return valid


# ---------------- Entities & Library ----------------

def upsert_entity(kind: str, entity_id: str, payload: Dict[str, Any]) -> None:
    conn = get_conn()
    conn.execute(
        """
        INSERT INTO entities (kind, id, payload, updated_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT (kind, id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = CURRENT_TIMESTAMP
        """,
        (kind, entity_id, json.dumps(payload)),
    )
    conn.commit()
    conn.close()


def get_entity(kind: str, entity_id: str) -> Optional[Dict[str, Any]]:
    conn = get_conn()
    row = conn.execute("SELECT payload FROM entities WHERE kind = ? AND id = ?", (kind, entity_id)).fetchone()
    conn.close()
    if not row:
        return None
    return json.loads(row["payload"])


def get_library_state(user_id: str = "guest") -> Dict[str, Any]:
    conn = get_conn()
    likes = [
        r["track_id"]
        for r in conn.execute("SELECT track_id FROM user_likes WHERE user_id = ? ORDER BY added_at DESC", (user_id,)).fetchall()
    ]
    albums = [
        r["album_id"]
        for r in conn.execute("SELECT album_id FROM user_saved_albums WHERE user_id = ? ORDER BY added_at DESC", (user_id,)).fetchall()
    ]
    artists = [
        r["artist_id"]
        for r in conn.execute("SELECT artist_id FROM user_followed_artists WHERE user_id = ? ORDER BY added_at DESC", (user_id,)).fetchall()
    ]
    recents = [
        r["query"]
        for r in conn.execute("SELECT query FROM user_recent_searches WHERE user_id = ? ORDER BY searched_at DESC LIMIT 10", (user_id,)).fetchall()
    ]

    playlists_rows = conn.execute("SELECT * FROM playlists_v2 WHERE user_id = ? ORDER BY created_at DESC", (user_id,)).fetchall()
    playlists = []
    for r in playlists_rows:
        playlists.append(
            {
                "id": r["id"],
                "name": r["name"],
                "uri": f"verve:playlist:{r['id']}",
                "description": r["description"],
                "owner": {"id": user_id, "display_name": "You"},
                "public": True,
                "collaborative": False,
                "followers": 1,
                "accentColor": r["accent_color"],
                "images": [{"url": r["image_url"], "width": 300, "height": 300}] if r["image_url"] else [],
                "trackIds": json.loads(r["track_ids"] or "[]"),
                "isUserCreated": True,
            }
        )

    needed_tracks = set(likes)
    for pl in playlists:
        needed_tracks.update(pl["trackIds"])

    conn.close()
    hydrated_tracks = [e for tid in needed_tracks if (e := get_entity("track", tid))]
    hydrated_albums = [e for aid in albums if (e := get_entity("album", aid))]
    hydrated_artists = [e for art_id in artists if (e := get_entity("artist", art_id))]

    return {
        "likedTrackIds": likes,
        "savedAlbumIds": albums,
        "followedArtistIds": artists,
        "recentSearches": recents,
        "userPlaylists": playlists,
        "hydratedTracks": hydrated_tracks,
        "hydratedAlbums": hydrated_albums,
        "hydratedArtists": hydrated_artists,
    }


def toggle_like(user_id: str, track_id: str, track_payload: Optional[Dict[str, Any]] = None) -> bool:
    if track_payload:
        upsert_entity("track", track_id, track_payload)
    conn = get_conn()
    exists = conn.execute("SELECT 1 FROM user_likes WHERE user_id = ? AND track_id = ?", (user_id, track_id)).fetchone()
    if exists:
        conn.execute("DELETE FROM user_likes WHERE user_id = ? AND track_id = ?", (user_id, track_id))
        liked = False
    else:
        conn.execute("INSERT INTO user_likes (user_id, track_id) VALUES (?, ?)", (user_id, track_id))
        liked = True
    conn.commit()
    conn.close()
    return liked


def toggle_save_album(user_id: str, album_id: str, album_payload: Optional[Dict[str, Any]] = None) -> bool:
    if album_payload:
        upsert_entity("album", album_id, album_payload)
    conn = get_conn()
    exists = conn.execute("SELECT 1 FROM user_saved_albums WHERE user_id = ? AND album_id = ?", (user_id, album_id)).fetchone()
    if exists:
        conn.execute("DELETE FROM user_saved_albums WHERE user_id = ? AND album_id = ?", (user_id, album_id))
        saved = False
    else:
        conn.execute("INSERT INTO user_saved_albums (user_id, album_id) VALUES (?, ?)", (user_id, album_id))
        saved = True
    conn.commit()
    conn.close()
    return saved


def toggle_follow_artist(user_id: str, artist_id: str, artist_payload: Optional[Dict[str, Any]] = None) -> bool:
    if artist_payload:
        upsert_entity("artist", artist_id, artist_payload)
    conn = get_conn()
    exists = conn.execute("SELECT 1 FROM user_followed_artists WHERE user_id = ? AND artist_id = ?", (user_id, artist_id)).fetchone()
    if exists:
        conn.execute("DELETE FROM user_followed_artists WHERE user_id = ? AND artist_id = ?", (user_id, artist_id))
        followed = False
    else:
        conn.execute("INSERT INTO user_followed_artists (user_id, artist_id) VALUES (?, ?)", (user_id, artist_id))
        followed = True
    conn.commit()
    conn.close()
    return followed


def create_user_playlist(user_id: str, pl_id: str, name: str, description: str, accent_color: str, image_url: str) -> Dict[str, Any]:
    conn = get_conn()
    conn.execute(
        "INSERT INTO playlists_v2 (id, user_id, name, description, accent_color, image_url, track_ids) VALUES (?, ?, ?, ?, ?, ?, '[]')",
        (pl_id, user_id, name, description, accent_color, image_url),
    )
    conn.commit()
    conn.close()
    return {
        "id": pl_id,
        "name": name,
        "uri": f"verve:playlist:{pl_id}",
        "description": description,
        "owner": {"id": user_id, "display_name": "You"},
        "public": True,
        "collaborative": False,
        "followers": 1,
        "accentColor": accent_color,
        "images": [{"url": image_url, "width": 300, "height": 300}] if image_url else [],
        "trackIds": [],
        "isUserCreated": True,
    }


def update_user_playlist(user_id: str, pl_id: str, name: str, description: str) -> None:
    conn = get_conn()
    conn.execute("UPDATE playlists_v2 SET name = ?, description = ? WHERE id = ? AND user_id = ?", (name, description, pl_id, user_id))
    conn.commit()
    conn.close()


def delete_user_playlist(user_id: str, pl_id: str) -> None:
    conn = get_conn()
    conn.execute("DELETE FROM playlists_v2 WHERE id = ? AND user_id = ?", (pl_id, user_id))
    conn.commit()
    conn.close()


def mutate_playlist_track(
    user_id: str, pl_id: str, track_id: str, add: bool, track_payload: Optional[Dict[str, Any]] = None
) -> List[str]:
    if add and track_payload:
        upsert_entity("track", track_id, track_payload)
    conn = get_conn()
    row = conn.execute("SELECT track_ids FROM playlists_v2 WHERE id = ? AND user_id = ?", (pl_id, user_id)).fetchone()
    if not row:
        conn.close()
        return []
    ids: List[str] = json.loads(row["track_ids"] or "[]")
    if add:
        if track_id not in ids:
            ids.append(track_id)
    else:
        ids = [x for x in ids if x != track_id]
    conn.execute("UPDATE playlists_v2 SET track_ids = ? WHERE id = ? AND user_id = ?", (json.dumps(ids), pl_id, user_id))
    conn.commit()
    conn.close()
    return ids


def add_recent_search(user_id: str, query: str) -> None:
    conn = get_conn()
    conn.execute(
        """
        INSERT INTO user_recent_searches (user_id, query, searched_at) VALUES (?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT (user_id, query) DO UPDATE SET searched_at = CURRENT_TIMESTAMP
        """,
        (user_id, query),
    )
    conn.commit()
    conn.close()


def clear_recent_searches(user_id: str) -> None:
    conn = get_conn()
    conn.execute("DELETE FROM user_recent_searches WHERE user_id = ?", (user_id,))
    conn.commit()
    conn.close()


# ---------------- Hybrid RAG History & Vector Memory ----------------

def log_playback_event(
    user_id: str,
    track_id: str,
    title: str,
    artists: str = "",
    album: str = "",
    image_url: str = "",
    accent_color: str = "#10b981",
    duration_ms: int = 0,
    ms_played: int = 0,
    skipped: bool = False,
    played_at: Optional[int] = None,
) -> int:
    ts = int(played_at if played_at is not None else time.time())
    conn = get_conn()
    params = (
        user_id,
        track_id,
        title.strip()[:200],
        artists.strip()[:200],
        album.strip()[:200],
        image_url[:500],
        accent_color[:32],
        int(duration_ms),
        int(ms_played),
        1 if skipped else 0,
        ts,
    )
    if is_postgres():
        cur = conn.execute(
            """
            INSERT INTO listening_history
                (user_id, track_id, title, artists, album, image_url, accent_color, duration_ms, ms_played, skipped, played_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            RETURNING id
            """,
            params,
        )
        row = cur.fetchone()
        row_id = int(row["id"]) if row else 0
    else:
        cur = conn.execute(
            """
            INSERT INTO listening_history
                (user_id, track_id, title, artists, album, image_url, accent_color, duration_ms, ms_played, skipped, played_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            params,
        )
        row_id = int(cur.lastrowid or 0)
    conn.commit()
    conn.close()
    return row_id


def get_listening_history(
    user_id: str,
    since_seconds: Optional[int] = None,
    prefix: str = "",
    include_skipped: bool = False,
    limit: int = 40,
) -> List[Dict[str, Any]]:
    conn = get_conn()
    clauses = ["user_id = ?"]
    params: List[Any] = [user_id]
    if since_seconds is not None and since_seconds > 0:
        clauses.append("played_at >= ?")
        params.append(int(time.time()) - int(since_seconds))
    if not include_skipped:
        clauses.append("skipped = 0")
    q = prefix.strip().lower()
    if q:
        clauses.append("(lower(title) LIKE ? OR lower(artists) LIKE ? OR lower(album) LIKE ?)")
        like_pat = f"%{q}%"
        params.extend([f"{q}%", like_pat, like_pat])

    sql = f"""
        SELECT track_id,
               MAX(title) AS title,
               MAX(artists) AS artists,
               MAX(album) AS album,
               MAX(image_url) AS image_url,
               MAX(accent_color) AS accent_color,
               MAX(duration_ms) AS duration_ms,
               MAX(ms_played) AS ms_played,
               MIN(skipped) AS skipped,
               MAX(played_at) AS played_at,
               COUNT(*) AS play_count
        FROM listening_history
        WHERE {' AND '.join(clauses)}
        GROUP BY track_id
        ORDER BY played_at DESC
        LIMIT ?
    """
    params.append(int(limit))
    rows = [dict(r) for r in conn.execute(sql, tuple(params)).fetchall()]
    conn.close()
    return rows


def get_skipped_track_ids(user_id: str, limit: int = 50) -> set[str]:
    conn = get_conn()
    rows = conn.execute(
        """
        SELECT track_id
        FROM listening_history
        WHERE user_id = ? AND skipped = 1
        GROUP BY track_id
        HAVING MAX(id) > COALESCE(
            (SELECT MAX(lh2.id) FROM listening_history lh2 WHERE lh2.user_id = ? AND lh2.track_id = listening_history.track_id AND lh2.skipped = 0),
            0
        )
        LIMIT ?
        """,
        (user_id, user_id, int(limit)),
    ).fetchall()
    conn.close()
    return {str(r["track_id"]) for r in rows}


def upsert_track_vector(
    track_id: str,
    title: str,
    artists: str,
    metadata_text: str,
    embedding: List[float],
    payload: Dict[str, Any],
) -> None:
    conn = get_conn()
    conn.execute(
        """
        INSERT INTO track_vectors
            (track_id, title, artists, metadata_text, embedding_json, payload, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (track_id) DO UPDATE SET
            title = EXCLUDED.title,
            artists = EXCLUDED.artists,
            metadata_text = EXCLUDED.metadata_text,
            embedding_json = EXCLUDED.embedding_json,
            payload = EXCLUDED.payload,
            updated_at = EXCLUDED.updated_at
        """,
        (track_id, title[:200], artists[:200], metadata_text[:500], json.dumps(embedding), json.dumps(payload), int(time.time())),
    )
    conn.commit()
    conn.close()


def get_all_track_vectors(limit: int = 600) -> List[Dict[str, Any]]:
    conn = get_conn()
    rows = conn.execute(
        "SELECT track_id, title, artists, metadata_text, embedding_json, payload, updated_at FROM track_vectors ORDER BY updated_at DESC LIMIT ?",
        (int(limit),),
    ).fetchall()
    conn.close()
    out: List[Dict[str, Any]] = []
    for r in rows:
        item = dict(r)
        try:
            item["embedding"] = json.loads(item.pop("embedding_json"))
            item["payload"] = json.loads(item["payload"])
        except Exception:
            item["embedding"] = []
            item["payload"] = {}
        out.append(item)
    return out


# ---------------- Cross-Platform Import & Sync Persistence ----------------

def upsert_oauth_connection(
    user_id: str,
    provider: str,
    access_token: str,
    refresh_token: str = "",
    client_id: str = "",
    display_name: str = "",
    avatar_url: str = "",
    expires_at: int = 0,
) -> None:
    conn = get_conn()
    conn.execute(
        """
        INSERT INTO oauth_connections
            (user_id, provider, display_name, avatar_url, access_token, refresh_token, client_id, expires_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (user_id, provider) DO UPDATE SET
            display_name = EXCLUDED.display_name,
            avatar_url = EXCLUDED.avatar_url,
            access_token = EXCLUDED.access_token,
            refresh_token = COALESCE(NULLIF(EXCLUDED.refresh_token, ''), oauth_connections.refresh_token),
            client_id = EXCLUDED.client_id,
            expires_at = EXCLUDED.expires_at,
            updated_at = EXCLUDED.updated_at
        """,
        (user_id, provider, display_name[:120], avatar_url[:500], access_token, refresh_token, client_id[:160], int(expires_at), int(time.time())),
    )
    conn.commit()
    conn.close()


def get_oauth_connection(user_id: str, provider: str) -> Optional[Dict[str, Any]]:
    conn = get_conn()
    row = conn.execute(
        "SELECT user_id, provider, display_name, avatar_url, access_token, refresh_token, client_id, expires_at, updated_at FROM oauth_connections WHERE user_id = ? AND provider = ?",
        (user_id, provider),
    ).fetchone()
    conn.close()
    return dict(row) if row else None


def list_oauth_connections(user_id: str) -> List[Dict[str, Any]]:
    conn = get_conn()
    rows = conn.execute(
        "SELECT provider, display_name, avatar_url, updated_at FROM oauth_connections WHERE user_id = ?",
        (user_id,),
    ).fetchall()
    conn.close()
    return [dict(r) for r in rows]


def delete_oauth_connection(user_id: str, provider: str) -> None:
    conn = get_conn()
    conn.execute("DELETE FROM oauth_connections WHERE user_id = ? AND provider = ?", (user_id, provider))
    conn.commit()
    conn.close()


def add_user_like_if_missing(user_id: str, track_id: str, payload: Optional[Dict[str, Any]] = None) -> None:
    if payload:
        upsert_entity("track", track_id, payload)
    conn = get_conn()
    conn.execute(
        "INSERT INTO user_likes (user_id, track_id) VALUES (?, ?) ON CONFLICT (user_id, track_id) DO NOTHING",
        (user_id, track_id),
    )
    conn.commit()
    conn.close()


def upsert_sync_source(
    sync_id: str,
    user_id: str,
    provider: str,
    source_label: str,
    source_url: str = "",
    target_kind: str = "liked",
    target_playlist_id: str = "",
    last_track_count: int = 0,
) -> Dict[str, Any]:
    now = int(time.time())
    conn = get_conn()
    conn.execute(
        """
        INSERT INTO sync_sources
            (id, user_id, provider, source_label, source_url, target_kind, target_playlist_id, last_track_count, last_synced_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET
            source_label = EXCLUDED.source_label,
            source_url = EXCLUDED.source_url,
            target_kind = EXCLUDED.target_kind,
            target_playlist_id = EXCLUDED.target_playlist_id,
            last_track_count = EXCLUDED.last_track_count,
            last_synced_at = EXCLUDED.last_synced_at
        """,
        (sync_id, user_id, provider, source_label[:160], source_url[:500], target_kind, target_playlist_id, int(last_track_count), now),
    )
    conn.commit()
    conn.close()
    return {
        "id": sync_id,
        "provider": provider,
        "sourceLabel": source_label[:160],
        "sourceUrl": source_url[:500],
        "targetKind": target_kind,
        "targetPlaylistId": target_playlist_id,
        "lastTrackCount": int(last_track_count),
        "lastSyncedAt": now,
    }


def list_sync_sources(user_id: str) -> List[Dict[str, Any]]:
    conn = get_conn()
    rows = conn.execute(
        "SELECT id, provider, source_label, source_url, target_kind, target_playlist_id, last_track_count, last_synced_at FROM sync_sources WHERE user_id = ? ORDER BY last_synced_at DESC",
        (user_id,),
    ).fetchall()
    conn.close()
    return [
        {
            "id": r["id"],
            "provider": r["provider"],
            "sourceLabel": r["source_label"],
            "sourceUrl": r["source_url"],
            "targetKind": r["target_kind"],
            "targetPlaylistId": r["target_playlist_id"],
            "lastTrackCount": r["last_track_count"],
            "lastSyncedAt": r["last_synced_at"],
        }
        for r in rows
    ]


def delete_sync_source(user_id: str, sync_id: str) -> None:
    conn = get_conn()
    conn.execute("DELETE FROM sync_sources WHERE id = ? AND user_id = ?", (sync_id, user_id))
    conn.commit()
    conn.close()
