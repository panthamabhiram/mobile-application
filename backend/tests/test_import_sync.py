import inspect
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
from fastapi.testclient import TestClient

from app import auth, db, import_sync_router, main as app_main
from app.main import app
from app.services import music_service


class ImportSyncTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._tmpdir = tempfile.TemporaryDirectory()
        cls._orig_db_path = db.DB_PATH
        db.DB_PATH = Path(cls._tmpdir.name) / "test_import_sync.db"
        db.init_db()
        cls.client = TestClient(app)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.client.close()
        db.DB_PATH = cls._orig_db_path
        cls._tmpdir.cleanup()

    def test_providers_metadata(self) -> None:
        res = self.client.get("/api/import/providers")
        self.assertEqual(res.status_code, 200)
        ids = {p["id"]: p for p in res.json()["providers"]}
        self.assertIn("spotify", ids)
        self.assertIn("youtube_music", ids)
        self.assertIn("jiosaavn", ids)
        self.assertIn("amazon_music", ids)
        self.assertTrue(ids["spotify"]["oauthSupported"])
        self.assertFalse(ids["amazon_music"]["oauthSupported"])

    def test_oauth_pkce_url_with_client_id(self) -> None:
        res = self.client.post(
            "/api/import/oauth/authorize-url",
            json={
                "provider": "spotify",
                "redirectUri": "http://localhost:5173/import",
                "clientId": "test-client-123",
            },
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertIn("https://accounts.spotify.com/authorize", data["authorizeUrl"])
        self.assertIn("code_challenge_method=S256", data["authorizeUrl"])
        self.assertIn("user-library-modify", data["authorizeUrl"])

    def test_parse_csv_and_text(self) -> None:
        csv_body = "Track Name,Artist Name(s),Album Name\nNuvvunte Chaley,Anirudh Ravichander,Andhra King\nGehra Hua,Arijit Singh,Dhurandhar\n"
        r1 = self.client.post("/api/import/parse", json={"provider": "spotify", "text": csv_body, "filename": "export.csv"})
        self.assertEqual(r1.status_code, 200)
        cols = r1.json()["collections"]
        self.assertEqual(len(cols), 1)
        self.assertEqual(cols[0]["trackCount"], 2)
        self.assertEqual(cols[0]["tracks"][0]["title"], "Nuvvunte Chaley")

        r2 = self.client.post("/api/import/parse", json={"provider": "text", "text": "The Beatles - Hey Jude\nDaft Punk - Instant Crush"})
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(r2.json()["collections"][0]["tracks"][0]["artist"], "The Beatles")

    def test_export_formats(self) -> None:
        tracks = [{"title": "Starlight", "artist": "Neon Pulse", "album": "After Midnight", "durationMs": 200000, "source": "verve"}]
        for fmt in ("csv", "json", "txt"):
            res = self.client.post("/api/import/export", json={"format": fmt, "name": "Liked Songs", "tracks": tracks})
            self.assertEqual(res.status_code, 200)
            self.assertIn("Starlight", res.json()["content"])

    def test_commit_and_sync_lifecycle(self) -> None:
        fake_yt_hit = [{
            "videoId": "vid_test_001",
            "title": "Nuvvunte Chaley",
            "artists": [{"id": "yt-art-1", "name": "Anirudh Ravichander"}],
            "album": {"id": "yt-alb-1", "name": "Andhra King"},
            "duration": "3:40",
            "thumbnails": [{"url": "https://i.ytimg.com/vi/vid_test_001/hqdefault.jpg"}],
        }]
        with patch("app.services.music_service.ytmusic.search", return_value=fake_yt_hit):
            res = self.client.post(
                "/api/import/commit",
                json={
                    "provider": "spotify",
                    "sourceUrl": "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M",
                    "addToLikedSongs": True,
                    "savePlaylists": False,
                    "keepSynced": True,
                    "collections": [{
                        "id": "col-1",
                        "kind": "playlist",
                        "name": "Test Transfer Mix",
                        "imageUrl": "",
                        "tracks": [{"title": "Nuvvunte Chaley", "artist": "Anirudh Ravichander", "album": "Andhra King", "durationMs": 220000, "imageUrl": "", "source": "spotify"}],
                    }],
                },
            )
        self.assertEqual(res.status_code, 200)
        d = res.json()
        self.assertEqual(d["matchedCount"], 1)
        self.assertIn("vid_test_001", d["likedTrackIdsAdded"])
        sync_id = d["syncSource"]["id"]

        ls = self.client.get("/api/import/syncs")
        self.assertEqual(ls.status_code, 200)
        self.assertTrue(any(s["id"] == sync_id for s in ls.json()["syncs"]))

        dl = self.client.delete(f"/api/import/syncs/{sync_id}")
        self.assertEqual(dl.status_code, 200)

    def test_parse_url_rejects_ssrf_and_fake_substrings(self) -> None:
        bad_urls = [
            "http://127.0.0.1:8000/?spotify.com",
            "https://evil.com/open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M",
            "https://evil.com/youtube.com/watch?v=abc",
            "https://notspotify.com/playlist/123",
            "http://localhost:8000/playlist/123",
            "file:///etc/passwd",
            "javascript:alert(1)",
        ]
        for bad in bad_urls:
            res = self.client.post("/api/import/parse", json={"provider": "auto", "url": bad})
            self.assertEqual(res.status_code, 400, msg=f"Expected 400 for {bad}, got {res.status_code}")

    def test_spotify_shortlink_rejects_internal_redirect_before_fetching_target(self) -> None:
        seen_hosts = []

        class FakeShortClient:
            async def __aenter__(self):
                return self

            async def __aexit__(self, exc_type, exc, tb):
                return False

            async def get(self, url, **kwargs):
                seen_hosts.append(url)
                return httpx.Response(302, headers={"location": "http://127.0.0.1:8000/internal-admin"})

        with patch("app.import_sync_router.httpx.AsyncClient", return_value=FakeShortClient()):
            res = self.client.post("/api/import/parse", json={"provider": "spotify", "url": "https://spotify.link/evilredir"})

        self.assertEqual(res.status_code, 400)
        self.assertEqual(seen_hosts, ["https://spotify.link/evilredir"])

    def test_oauth_exchange_enforces_user_binding(self) -> None:
        import_sync_router._OAUTH_STATES.clear()
        start_res = self.client.post(
            "/api/import/oauth/authorize-url",
            json={
                "provider": "spotify",
                "redirectUri": "http://localhost:5173/import",
                "clientId": "test-client-123",
            },
        )
        self.assertEqual(start_res.status_code, 200)
        state = start_res.json()["state"]

        other_token = auth.create_access_token("usr-attacker", "attacker", "local")
        bad_exchange = self.client.post(
            "/api/import/oauth/exchange",
            headers={"Authorization": f"Bearer {other_token}"},
            json={
                "state": state,
                "code": "fake-code",
                "redirectUri": "http://localhost:5173/import",
            },
        )
        self.assertEqual(bad_exchange.status_code, 400)
        self.assertIn(state, import_sync_router._OAUTH_STATES)
        import_sync_router._OAUTH_STATES.pop(state, None)

    def test_run_saved_sync_updates_target_playlist(self) -> None:
        hit_one = [{
            "videoId": "vid_sync_001",
            "title": "Song One",
            "artists": [{"id": "yt-art-s1", "name": "Artist One"}],
            "album": {"id": "yt-alb-s1", "name": "Album One"},
            "duration": "3:30",
            "thumbnails": [],
        }]
        with patch("app.services.music_service.ytmusic.search", return_value=hit_one):
            commit_res = self.client.post(
                "/api/import/commit",
                json={
                    "provider": "spotify",
                    "sourceUrl": "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M",
                    "addToLikedSongs": False,
                    "savePlaylists": True,
                    "keepSynced": True,
                    "collections": [{
                        "id": "col-sync-pl",
                        "kind": "playlist",
                        "name": "Target Sync Playlist",
                        "imageUrl": "",
                        "tracks": [{"title": "Song One", "artist": "Artist One", "album": "Album One", "durationMs": 210000, "imageUrl": "", "source": "spotify"}],
                    }],
                },
            )
        self.assertEqual(commit_res.status_code, 200)
        commit_data = commit_res.json()
        pl_id = commit_data["createdPlaylists"][0]["id"]
        sync_id = commit_data["syncSource"]["id"]

        parsed_update = {
            "provider": "spotify",
            "sourceUrl": "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M",
            "collections": [{
                "id": "col-sync-pl",
                "kind": "playlist",
                "name": "Target Sync Playlist",
                "imageUrl": "",
                "tracks": [{"title": "Song Two", "artist": "Artist Two", "album": "Album Two", "durationMs": 225000, "imageUrl": "", "source": "spotify"}],
            }],
        }
        hit_two = [{
            "videoId": "vid_sync_002",
            "title": "Song Two",
            "artists": [{"id": "yt-art-s2", "name": "Artist Two"}],
            "album": {"id": "yt-alb-s2", "name": "Album Two"},
            "duration": "3:45",
            "thumbnails": [],
        }]
        with (
            patch("app.import_sync_router._parse_url_source", new=AsyncMock(return_value=parsed_update)),
            patch("app.services.music_service.ytmusic.search", return_value=hit_two),
        ):
            sync_res = self.client.post(f"/api/import/syncs/{sync_id}/run")
        self.assertEqual(sync_res.status_code, 200)
        self.assertEqual(sync_res.json().get("updatedPlaylistId"), pl_id)

        lib = db.get_library_state("guest")
        pl = next((p for p in lib["userPlaylists"] if p["id"] == pl_id), None)
        self.assertIsNotNone(pl)
        self.assertIn("vid_sync_001", pl["trackIds"])
        self.assertIn("vid_sync_002", pl["trackIds"])

        self.client.delete(f"/api/import/syncs/{sync_id}")

    def test_stream_audio_falls_back_to_jiosaavn_on_upstream_403(self) -> None:
        music_service._stream_cache.clear()
        yt_url = "https://yt.example.invalid/videoplayback?itag=18"
        saavn_url = "https://saavn.example.invalid/full_320.mp4"

        class FakeStreamResp:
            def __init__(self, status_code: int, headers: dict, payload: bytes) -> None:
                self.status_code = status_code
                self.headers = headers
                self._payload = payload

            async def aiter_bytes(self, chunk_size: int = 131072):
                if self._payload:
                    yield self._payload

            async def aclose(self) -> None:
                return None

        class FakeYDL:
            def __init__(self, opts):
                self.opts = opts

            def __enter__(self):
                return self

            def __exit__(self, exc_type, exc, tb):
                return False

            def extract_info(self, url, download=False):
                return {"url": yt_url, "ext": "mp4", "duration": 212, "filesize": 5000000, "http_headers": {"User-Agent": "Mozilla/5.0"}}

        async def fake_send(req, stream=True):
            if str(req.url) == yt_url:
                return FakeStreamResp(403, {}, b"")
            return FakeStreamResp(200, {"content-type": "audio/mp4", "content-length": "11"}, b"FULL_AUDIO_")

        saavn_payload = {"url": saavn_url, "ext": "mp4", "duration": 262, "filesize": 10779167, "headers": {"User-Agent": "Mozilla/5.0"}}
        active_client = app_main._get_stream_client()
        with (
            patch("app.services.music_service.yt_dlp.YoutubeDL", FakeYDL),
            patch("app.services.music_service._resolve_jiosaavn", new=AsyncMock(return_value=saavn_payload)),
            patch.object(active_client, "send", new=AsyncMock(side_effect=fake_send)),
        ):
            res = self.client.get("/api/stream/vid_403_test", params={"title": "Full Length Song", "artist": "Test Artist"})

        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.headers.get("content-type"), "audio/mp4")
        self.assertEqual(res.content, b"FULL_AUDIO_")

    def test_no_itunes_or_30s_preview_fallback_in_music_service(self) -> None:
        import asyncio

        self.assertFalse(hasattr(music_service, "_resolve_itunes"))
        src = inspect.getsource(music_service._resolve_jiosaavn)
        self.assertNotIn("media_preview_url", src)
        svc_src = inspect.getsource(music_service)
        self.assertNotIn("abs(hash(", svc_src)

        class FakeResp:
            def __init__(self, status_code: int, body: dict) -> None:
                self.status_code = status_code
                self._body = body

            def json(self) -> dict:
                return self._body

        async def fake_get(url, **kwargs):
            if "jiosaavn.com" in url:
                return FakeResp(
                    200,
                    {
                        "results": [
                            {
                                "song": "Test Preview Only",
                                "encrypted_media_url": "",
                                "media_preview_url": "https://preview.saavncdn.com/only_30s.mp4",
                                "duration": "180",
                            }
                        ]
                    },
                )
            return FakeResp(200, {"data": {"results": []}})

        fake_client = MagicMock()
        fake_client.get = AsyncMock(side_effect=fake_get)
        with patch("app.services.music_service._get_http_client", return_value=fake_client):
            res = asyncio.run(music_service._resolve_jiosaavn("Test Preview Only", "Artist"))
        self.assertIsNone(res)

    def test_jiosaavn_strict_matching_blocks_wrong_artist_and_covers(self) -> None:
        import asyncio

        fake_catalog = {
            "hun ishq main atif aslam": [
                {
                    "name": "O'Meri Laila",
                    "language": "hindi",
                    "primaryArtists": "Atif Aslam",
                    "artists": {"primary": [{"name": "Atif Aslam"}], "all": [{"name": "Atif Aslam"}]},
                    "album": {"name": "Laila Majnu"},
                    "downloadUrl": [{"quality": "320kbps", "url": "https://aac.saavncdn.com/wrong1.mp4"}],
                }
            ],
            "hun ishq main": [
                {
                    "name": "Hun Ishq Main",
                    "language": "punjabi",
                    "primaryArtists": "Sidhu Moose Wala, Dilpreet Dhillon",
                    "artists": {"primary": [{"name": "Sidhu Moose Wala"}, {"name": "Dilpreet Dhillon"}]},
                    "album": {"name": "Hun Ishq Main"},
                    "downloadUrl": [{"quality": "320kbps", "url": "https://aac.saavncdn.com/wrong_artist.mp4"}],
                }
            ],
            "yama dystinct": [
                {
                    "name": "Yamaho Yama",
                    "language": "telugu",
                    "primaryArtists": "Mani Sharma, Tippu",
                    "artists": {"primary": [{"name": "Mani Sharma"}, {"name": "Tippu"}]},
                    "album": {"name": "Chirutha"},
                    "downloadUrl": [{"quality": "320kbps", "url": "https://aac.saavncdn.com/wrong_yama.mp4"}],
                }
            ],
            "like jennie jennie": [
                {
                    "name": "LIKE JENNIE (HYPERTECHNO)",
                    "language": "instrumental",
                    "primaryArtists": "HYPERAVE, BassTon",
                    "artists": {"primary": [{"name": "HYPERAVE"}, {"name": "BassTon"}], "all": [{"name": "Jennie Kim"}]},
                    "album": {"name": "LIKE JENNIE"},
                    "downloadUrl": [{"quality": "320kbps", "url": "https://aac.saavncdn.com/wrong_techno.mp4"}],
                }
            ],
            "apt. rose": [
                {
                    "name": "APT (Piano Version)",
                    "language": "instrumental",
                    "primaryArtists": "Capybara Piano",
                    "artists": {"primary": [{"name": "Capybara Piano"}], "all": [{"name": "Bruno Mars"}, {"name": "Rose"}]},
                    "album": {"name": "APT (Piano Version)"},
                    "downloadUrl": [{"quality": "320kbps", "url": "https://aac.saavncdn.com/wrong_piano.mp4"}],
                }
            ],
            "gehra hua shashwat sachdev": [
                {
                    "name": "Gehra Hua",
                    "language": "hindi",
                    "primaryArtists": "Irshad Kamil, Arijit Singh, Shashwat Sachdev",
                    "artists": {"primary": [{"name": "Irshad Kamil"}, {"name": "Arijit Singh"}, {"name": "Shashwat Sachdev"}]},
                    "album": {"name": "Dhurandhar"},
                    "duration": "240",
                    "downloadUrl": [{"quality": "320kbps", "url": "https://aac.saavncdn.com/gehra_hua_320.mp4"}],
                }
            ],
        }

        class FakeResp:
            def __init__(self, status_code: int, body: dict) -> None:
                self.status_code = status_code
                self._body = body

            def json(self) -> dict:
                return self._body

        async def fake_get(url, **kwargs):
            if "saavn.sumit.co" in url:
                q = str((kwargs.get("params") or {}).get("query") or "").lower().strip()
                return FakeResp(200, {"data": {"results": fake_catalog.get(q, [])}})
            return FakeResp(200, {"results": []})

        fake_client = MagicMock()
        fake_client.get = AsyncMock(side_effect=fake_get)
        with patch("app.services.music_service._get_http_client", return_value=fake_client):
            self.assertIsNone(asyncio.run(music_service._resolve_jiosaavn("Hun Ishq Main", "Atif Aslam")))
            self.assertIsNone(asyncio.run(music_service._resolve_jiosaavn("YAMA", "DYSTINCT")))
            self.assertIsNone(asyncio.run(music_service._resolve_jiosaavn("like JENNIE (Extended Remix)", "JENNIE")))
            self.assertIsNone(asyncio.run(music_service._resolve_jiosaavn("APT.", "ROSÉ, Bruno Mars")))
            ok = asyncio.run(music_service._resolve_jiosaavn('Gehra Hua (From "Dhurandhar")', "Shashwat Sachdev"))
            self.assertIsNotNone(ok)
            self.assertEqual(ok["url"], "https://aac.saavncdn.com/gehra_hua_320.mp4")

            # Pipe-delimited "<Movie> Video Songs | <Song> Video Song | <Actor>" must resolve <Song>
            # even when JioSaavn spells the root track "Niluvaddham" (ddh) without actor singer overlap
            fake_catalog["nuvvostanante nenoddantana"] = [
                {
                    "id": "nilu123",
                    "name": "Niluvaddham",
                    "language": "telugu",
                    "primaryArtists": "Karthik, Sumangali, Devi Sri Prasad",
                    "artists": {"primary": [{"name": "Karthik"}, {"name": "Devi Sri Prasad"}]},
                    "album": {"name": "Nuvvostanante Nenoddantana"},
                    "duration": "295",
                    "downloadUrl": [{"quality": "320kbps", "url": "https://aac.saavncdn.com/niluvaddam_320.mp4"}],
                }
            ]
            pipe_ok = asyncio.run(
                music_service._resolve_jiosaavn(
                    "Nuvvostanante Nenoddantana Video Songs | Niluvaddam Ninne Video Song | Siddharth",
                    "Siddharth",
                )
            )
            self.assertIsNotNone(pipe_ok)
            self.assertEqual(pipe_ok["url"], "https://aac.saavncdn.com/niluvaddam_320.mp4")

            # Hybrid search_all prioritizes clean studio 320kbps saavn track ahead of duplicate pipe Video Song upload
            music_service._search_cache.clear()
            yt_pipe_hit = [
                {
                    "videoId": "yt-pipe-nilu",
                    "title": "Nuvvostanante Nenoddantana Video Songs | Niluvaddam Ninne Video Song | Siddharth",
                    "artists": [{"id": "a-tips", "name": "Tips Telugu"}],
                    "album": {"id": "alb-nn", "name": "Nuvvostanante Nenoddantana"},
                    "duration": "4:55",
                    "thumbnails": [],
                }
            ]
            with (
                patch("app.services.music_service.ytmusic.search", return_value=yt_pipe_hit),
                patch(
                    "app.services.music_service.search_jiosaavn_catalog",
                    new=AsyncMock(
                        return_value=[
                            {
                                "id": "saavn-wrong-short",
                                "name": "Ninne Ninne",
                                "artists": [{"id": "s-other", "name": "Chakri"}],
                                "albumName": "Desamuduru",
                                "duration_ms": 240000,
                                "language": "telugu",
                                "source": "saavn",
                                "previewUrl": "/api/stream/saavn-wrong-short",
                            },
                            {
                                "id": "saavn-nilu123",
                                "name": "Niluvaddham",
                                "artists": [{"id": "s-karthik", "name": "Karthik"}],
                                "albumName": "Nuvvostanante Nenoddantana",
                                "duration_ms": 295000,
                                "language": "telugu",
                                "source": "saavn",
                                "previewUrl": "/api/stream/saavn-nilu123",
                            },
                        ]
                    ),
                ),
            ):
                hybrid = asyncio.run(music_service.search_all("Niluvaddam Ninne"))
            self.assertEqual(hybrid["tracks"][0]["id"], "saavn-nilu123")
            self.assertNotIn("yt-pipe-nilu", [t["id"] for t in hybrid["tracks"]])

    def test_parallel_transfer_and_run_all_syncs(self) -> None:
        fake_yt_hit = [{
            "videoId": "vid_parallel_001",
            "title": "Parallel Groove",
            "artists": [{"id": "yt-art-p1", "name": "Parallel Artist"}],
            "album": {"id": "yt-alb-p1", "name": "Parallel Album"},
            "duration": "3:55",
            "thumbnails": [],
        }]
        with patch("app.services.music_service.ytmusic.search", return_value=fake_yt_hit):
            res = self.client.post(
                "/api/import/parallel-transfer",
                json={
                    "runSavedSyncs": True,
                    "inbound": {
                        "provider": "spotify",
                        "sourceUrl": "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M",
                        "addToLikedSongs": True,
                        "savePlaylists": True,
                        "keepSynced": True,
                        "collections": [{
                            "id": "col-par-1",
                            "kind": "playlist",
                            "name": "Parallel Transfer Mix",
                            "imageUrl": "",
                            "tracks": [{"title": "Parallel Groove", "artist": "Parallel Artist", "album": "Parallel Album", "durationMs": 235000, "imageUrl": "", "source": "spotify"}],
                        }],
                    },
                    "outboundTargets": [
                        {
                            "provider": "csv",
                            "playlistName": "Verve Parallel Export",
                            "tracks": [{"title": "Parallel Groove", "artist": "Parallel Artist", "album": "Parallel Album", "durationMs": 235000, "source": "verve"}],
                        }
                    ],
                },
            )
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["parallel"])
        self.assertGreaterEqual(body["inbound"]["matchedCount"], 1)
        self.assertEqual(len(body["inbound"]["createdPlaylists"]), 1)
        self.assertEqual(len(body["outbound"]["results"]), 1)
        self.assertIn("Parallel Groove", body["outbound"]["results"][0]["content"])

        syncs = self.client.get("/api/import/syncs").json()["syncs"]
        self.assertTrue(any(s["sourceLabel"] == "Parallel Transfer Mix" for s in syncs))
        for s in syncs:
            self.client.delete(f"/api/import/syncs/{s['id']}")

    def test_lifespan_reentry_reopens_stream_client(self) -> None:
        with TestClient(app) as c1:
            self.assertEqual(c1.get("/api/health").status_code, 200)
        with TestClient(app) as c2:
            self.assertEqual(c2.get("/api/health").status_code, 200)
            from app.main import _get_stream_client
            self.assertFalse(_get_stream_client().is_closed)


if __name__ == "__main__":
    unittest.main()
