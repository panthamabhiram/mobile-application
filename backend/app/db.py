import json
import sqlite3
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

DB_PATH = Path(__file__).resolve().parent.parent / "spotify_re.db"


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    conn = get_conn()
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            username TEXT UNIQUE,
            phone TEXT UNIQUE,
            email TEXT UNIQUE,
            password_hash TEXT,
            display_name TEXT,
            provider TEXT DEFAULT 'local',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS otp_codes (
            phone TEXT PRIMARY KEY,
            code TEXT NOT NULL,
            expires_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS entities (
            kind TEXT NOT NULL,
            id TEXT NOT NULL,
            payload TEXT NOT NULL,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (kind, id)
        );

        CREATE TABLE IF NOT EXISTS user_likes (
            user_id TEXT NOT NULL,
            track_id TEXT NOT NULL,
            added_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, track_id)
        );

        CREATE TABLE IF NOT EXISTS user_saved_albums (
            user_id TEXT NOT NULL,
            album_id TEXT NOT NULL,
            added_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, album_id)
        );

        CREATE TABLE IF NOT EXISTS user_followed_artists (
            user_id TEXT NOT NULL,
            artist_id TEXT NOT NULL,
            added_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, artist_id)
        );

        CREATE TABLE IF NOT EXISTS playlists_v2 (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            name TEXT NOT NULL,
            description TEXT DEFAULT '',
            accent_color TEXT DEFAULT '#10b981',
            image_url TEXT DEFAULT '',
            track_ids TEXT DEFAULT '[]',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS user_recent_searches (
            user_id TEXT NOT NULL,
            query TEXT NOT NULL,
            searched_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, query)
        );
        """
    )
    conn.commit()
    conn.close()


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
    conn.execute("INSERT OR REPLACE INTO otp_codes (phone, code, expires_at) VALUES (?, ?, ?)", (phone.strip(), code, exp))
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
        "INSERT OR REPLACE INTO entities (kind, id, payload, updated_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP)",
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

    hydrated_tracks = [e for tid in needed_tracks if (e := get_entity("track", tid))]
    hydrated_albums = [e for aid in albums if (e := get_entity("album", aid))]
    hydrated_artists = [e for art_id in artists if (e := get_entity("artist", art_id))]

    conn.close()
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
    conn.execute("INSERT OR REPLACE INTO user_recent_searches (user_id, query, searched_at) VALUES (?, ?, CURRENT_TIMESTAMP)", (user_id, query))
    conn.commit()
    conn.close()


def clear_recent_searches(user_id: str) -> None:
    conn = get_conn()
    conn.execute("DELETE FROM user_recent_searches WHERE user_id = ?", (user_id,))
    conn.commit()
    conn.close()
