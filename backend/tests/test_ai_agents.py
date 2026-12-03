"""Isolated verification tests for Verve AI LangGraph prototype (History Search, New Released One, Playlist Builder)."""

import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app import db
from app.agents import router as ai_router, verve_graph
from app.main import app
from app.services import lyrics_translator, music_service


class TestVerveAIPrototype(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self._orig_db_path = db.DB_PATH
        db.DB_PATH = Path(self._tmpdir.name) / "test_verve_ai.db"
        ai_router._ai_chat_cache.clear()
        ai_router._user_rate_buckets.clear()
        db.init_db()
        self.client = TestClient(app)

    def tearDown(self) -> None:
        self.client.close()
        db.DB_PATH = self._orig_db_path
        self._tmpdir.cleanup()

    def test_playback_event_skip_filter_and_three_letter_recall(self) -> None:
        # 1. Record completed track played last night
        db.log_playback_event(
            user_id="guest",
            track_id="trk-kes-01",
            title="Kesariya",
            artists="Arijit Singh, Pritam",
            album="Brahmastra",
            duration_ms=268000,
            ms_played=250000,
            skipped=False,
            played_at=int(time.time()) - 3600 * 12,
        )
        # Index into vector memory via HTTP endpoint too
        r1 = self.client.post(
            "/api/ai/history/event",
            json={
                "trackId": "trk-kes-01",
                "title": "Kesariya",
                "artists": "Arijit Singh, Pritam",
                "album": "Brahmastra",
                "durationMs": 268000,
                "msPlayed": 250000,
                "genre": "Romantic Bollywood",
            },
        )
        self.assertEqual(r1.status_code, 200)
        self.assertFalse(r1.json()["skipped"])

        # 1b. Long inline SVG / artwork URLs should still accept cleanly with HTTP 200
        r_long = self.client.post(
            "/api/ai/history/event",
            json={
                "trackId": "trk-svg-1",
                "title": "Starlight Overdrive",
                "artists": "Neon Pulse",
                "imageUrl": "data:image/svg+xml;charset=utf-8," + ("x" * 1200),
                "durationMs": 32000,
                "msPlayed": 18000,
            },
        )
        self.assertEqual(r_long.status_code, 200)

        # 2. Record early skip (< 15s of >= 45s track)
        r_skip = self.client.post(
            "/api/ai/history/event",
            json={
                "trackId": "trk-skip-99",
                "title": "Kesariya Remix Skip",
                "artists": "Unknown DJ",
                "durationMs": 200000,
                "msPlayed": 5000,
            },
        )
        self.assertEqual(r_skip.status_code, 200)
        self.assertTrue(r_skip.json()["skipped"])

        # 3. 3-letter prefix recall should return Kesariya and suppress the skipped track
        r_rec = self.client.get("/api/ai/history/recall", params={"q": "kes"})
        self.assertEqual(r_rec.status_code, 200)
        tracks = r_rec.json()["tracks"]
        ids = [t["id"] for t in tracks]
        self.assertIn("trk-kes-01", ids)
        self.assertNotIn("trk-skip-99", ids)
        self.assertIn("History Search", tracks[0]["source_agent"])

    def test_langgraph_three_agents_and_zero_hallucination_gate(self) -> None:
        # Seed listening history + skip entry
        self.client.post(
            "/api/ai/history/event",
            json={
                "trackId": "trk-hist-1",
                "title": "Pavazha Malli",
                "artists": "Sai Abhyankkar",
                "album": "Indie Single",
                "durationMs": 252000,
                "msPlayed": 240000,
            },
        )
        self.client.post(
            "/api/ai/history/event",
            json={
                "trackId": "trk-skip-1",
                "title": "Early Skip Track",
                "artists": "Noise",
                "durationMs": 180000,
                "msPlayed": 3000,
            },
        )

        mock_home = {
            "teluguLatest": [
                {
                    "id": "yt-new-rel-1",
                    "name": "Gira Gira Gingiraagirey",
                    "artists": [{"id": "a1", "name": "Ram Miriyala", "uri": ""}],
                    "albumName": "Champion",
                    "images": [{"url": "https://example.com/art.jpg"}],
                    "duration_ms": 210000,
                }
            ]
        }
        mock_search = {
            "tracks": [
                {
                    "id": "yt-new-rel-2",
                    "name": "Fresh Release Beat",
                    "artists": [{"id": "a2", "name": "Anirudh", "uri": ""}],
                    "albumName": "Single 2026",
                    "images": [{"url": "https://example.com/art2.jpg"}],
                    "duration_ms": 195000,
                }
            ],
            "albums": [],
            "artists": [],
            "playlists": [],
        }

        with (
            patch("app.agents.verve_graph.music_service.get_home_feeds", new=AsyncMock(return_value=mock_home)),
            patch("app.agents.verve_graph.music_service.search_all", new=AsyncMock(return_value=mock_search)),
        ):
            res = self.client.post(
                "/api/ai/chat",
                json={
                    "query": "Suggest songs from my recent history mixed with new releases",
                    "agentMode": "auto",
                },
            )

        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["grounding_ok"])
        track_ids = [t["id"] for t in body["tracks"]]
        self.assertIn("trk-hist-1", track_ids)
        self.assertIn("yt-new-rel-1", track_ids)
        self.assertNotIn("trk-skip-1", track_ids)

        agent_names = [step["agent"] for step in body["trace_steps"]]
        self.assertIn("Router", agent_names)
        self.assertIn("History Search", agent_names)
        self.assertIn("New Released One", agent_names)
        self.assertIn("Playlist Builder", agent_names)

        status_res = self.client.get("/api/ai/status")
        self.assertEqual(status_res.status_code, 200)
        self.assertTrue(status_res.json()["production"])
        self.assertEqual(status_res.json()["storage"], "sqlite")
        self.assertEqual(status_res.json()["agents"], ["History Search", "New Released One", "Playlist Builder"])

        health_res = self.client.get("/api/health")
        self.assertEqual(health_res.status_code, 200)
        self.assertEqual(health_res.json()["version"], "2.3.0")

    def test_search_term_cleanup_cache_invalidation_and_rate_limit(self) -> None:
        cleaned = verve_graph._extract_catalog_search_terms("Suggest new songs based on my Telugu playlist")
        self.assertIn("Telugu", cleaned)
        self.assertNotIn("Suggest", cleaned)

        self.client.post(
            "/api/ai/history/event",
            json={"trackId": "t-cache-1", "title": "Devara Beat", "artists": "Anirudh", "durationMs": 200000, "msPlayed": 180000},
        )
        with (
            patch("app.agents.verve_graph.music_service.get_home_feeds", new=AsyncMock(return_value={})),
            patch("app.agents.verve_graph.music_service.search_all", new=AsyncMock(return_value={"tracks": []})),
        ):
            first = self.client.post("/api/ai/chat", json={"query": "Play my recent songs", "agentMode": "history_only"})
            second = self.client.post("/api/ai/chat", json={"query": "Play my recent songs", "agentMode": "history_only"})
            self.assertEqual(first.status_code, 200)
            self.assertFalse(first.json().get("cached", False))
            self.assertEqual(second.status_code, 200)
            self.assertTrue(second.json().get("cached", False))

            # New playback event invalidates user response cache
            self.client.post(
                "/api/ai/history/event",
                json={"trackId": "t-cache-2", "title": "Chuttamalle", "artists": "Shilpa Rao", "durationMs": 210000, "msPlayed": 190000},
            )
            after_event = self.client.post("/api/ai/chat", json={"query": "Play my recent songs", "agentMode": "history_only"})
            self.assertFalse(after_event.json().get("cached", False))

            # Exceeding 20 requests within window triggers HTTP 429 cleanly
            hit_429 = False
            for _ in range(25):
                r = self.client.post("/api/ai/chat", json={"query": "Play my recent songs", "agentMode": "history_only"})
                if r.status_code == 429:
                    hit_429 = True
                    break
            self.assertTrue(hit_429)

    def test_liked_songs_and_surprise_mix(self) -> None:
        # 1. Like a track in SQLite + include a recent play + client liked fallback
        db.toggle_like(
            "guest",
            "liked-sql-1",
            {
                "id": "liked-sql-1",
                "name": "Inkem Inkem Kavale",
                "artists": [{"id": "a1", "name": "Sid Sriram", "uri": ""}],
                "albumName": "Geetha Govindam",
                "duration_ms": 266000,
                "images": [{"url": "https://example.com/inkem.jpg"}],
            },
        )
        self.client.post(
            "/api/ai/history/event",
            json={
                "trackId": "recent-play-1",
                "title": "Butta Bomma",
                "artists": "Armaan Malik",
                "durationMs": 198000,
                "msPlayed": 180000,
            },
        )

        client_liked = [
            {
                "id": "liked-local-2",
                "name": "Samajavaragamana",
                "artists": [{"id": "a2", "name": "Sid Sriram", "uri": ""}],
                "albumName": "Ala Vaikunthapurramuloo",
                "duration_ms": 220000,
                "images": [],
            }
        ]
        with (
            patch("app.agents.verve_graph._get_gemini_key", return_value=""),
            patch("app.agents.verve_graph.music_service.get_home_feeds", new=AsyncMock(return_value={})),
            patch("app.agents.verve_graph.music_service.search_all", new=AsyncMock(return_value={"tracks": []})),
        ):
            res = self.client.post(
                "/api/ai/chat",
                json={
                    "query": "Give me a recent or surprise mix of my liked songs",
                    "agentMode": "auto",
                    "likedTracks": client_liked,
                },
            )
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["grounding_ok"])
        ids = {t["id"] for t in body["tracks"]}
        self.assertIn("liked-sql-1", ids)
        self.assertIn("liked-local-2", ids)
        self.assertIn("recent-play-1", ids)
        self.assertIn("Liked Songs", body["reply"])

    def test_lyrics_translator_telugu_and_hindi(self) -> None:
        # 1. Offline Indic Brahmic script romanization + detection
        self.assertEqual(lyrics_translator.detect_script_lang("నువ్వుంటే చాలే"), "te")
        self.assertEqual(lyrics_translator.detect_script_lang("तू अगर मेरी"), "hi")
        self.assertIsNone(lyrics_translator.detect_script_lang("City lights blur past the glow"))

        rom_te = lyrics_translator.romanize_indic("నువ్వుంటే చాలే")
        rom_hi = lyrics_translator.romanize_indic("तू अगर मेरी")
        self.assertTrue(rom_te and not lyrics_translator.has_non_latin(rom_te))
        self.assertTrue(rom_hi and not lyrics_translator.has_non_latin(rom_hi))

        # 2. Endpoint enrichment produces English primary words + original script preserved
        music_service._lyrics_cache.clear()
        with (
            patch(
                "app.services.lyrics_translator._translate_with_gemini",
                new=AsyncMock(return_value=None),
            ),
            patch(
                "app.services.lyrics_translator._translate_batch_mymemory",
                new=AsyncMock(return_value={"నువ్వుంటే చాలే": "As long as you are here"}),
            ),
            patch(
                "app.services.music_service.ytmusic.get_watch_playlist",
                return_value={"lyrics": "lyr-1"},
            ),
            patch(
                "app.services.music_service.ytmusic.get_lyrics",
                return_value={"lyrics": "నువ్వుంటే చాలే"},
            ),
        ):
            r = self.client.get("/api/lyrics/vid-te-1")
        self.assertEqual(r.status_code, 200)
        lines = r.json()["lines"]
        self.assertEqual(len(lines), 1)
        self.assertEqual(lines[0]["words"], "As long as you are here")
        self.assertEqual(lines[0]["english"], "As long as you are here")
        self.assertEqual(lines[0]["original"], "నువ్వుంటే చాలే")
        self.assertFalse(lyrics_translator.has_non_latin(lines[0]["romanized"]))


if __name__ == "__main__":
    unittest.main()
