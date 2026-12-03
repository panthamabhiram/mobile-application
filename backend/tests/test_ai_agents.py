"""Isolated verification tests for Verve AI LangGraph prototype (History Search, New Released One, Playlist Builder)."""

import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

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
            patch("app.agents.verve_graph.music_service.discover_web_music", new=AsyncMock(return_value=[])),
            patch("app.agents.verve_graph._gemini_web_discovery_seeds", new=AsyncMock(return_value=([], []))),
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
        from app.services import gemini_utils

        cleaned = verve_graph._extract_catalog_search_terms("Suggest new songs based on my Telugu playlist")
        self.assertIn("Telugu", cleaned)
        self.assertNotIn("Suggest", cleaned)

        mood_cleaned = verve_graph._extract_catalog_search_terms("my mood is too bad can make telugu songs playlist")
        self.assertTrue(mood_cleaned.lower().startswith("telugu"))
        self.assertNotIn("mood", mood_cleaned.lower())

        parsed = gemini_utils.parse_gemini_json([
            {"type": "text", "text": '```json\n{"reply": "Cheer up!\nEnjoy these.", "selected_ids": ["yt-1"]}\n```'}
        ])
        self.assertEqual(parsed["selected_ids"], ["yt-1"])
        self.assertIn("Cheer up!", parsed["reply"])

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
            patch("app.agents.verve_graph.music_service.discover_web_music", new=AsyncMock(return_value=[])),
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

    def test_simple_qa_and_history_mood_analysis(self) -> None:
        # 1. Pure factual Q&A should answer directly with 0 forced playlist tracks
        with patch("app.agents.verve_graph._get_gemini_key", return_value=""):
            r_hi = self.client.post("/api/ai/chat", json={"query": "Hi there!", "agentMode": "auto"})
        self.assertEqual(r_hi.status_code, 200)
        b_hi = r_hi.json()
        self.assertTrue(b_hi["grounding_ok"])
        self.assertEqual(b_hi["tracks"], [])
        self.assertIn("Verve AI DJ", b_hi["reply"])
        self.assertNotIn("New Released One", [s["agent"] for s in b_hi["trace_steps"]])

        # Mocked Gemini Q&A answer returns direct response without forcing random songs
        fake_llm = MagicMock()
        fake_llm.ainvoke = AsyncMock(
            return_value=MagicMock(content='{"reply": "Butta Bomma was sung by Armaan Malik for Ala Vaikunthapurramuloo.", "selected_ids": []}')
        )
        with (
            patch("app.agents.verve_graph._get_gemini_key", return_value="fake-key"),
            patch("app.agents.verve_graph.gemini_utils.create_gemini_llm", return_value=fake_llm),
        ):
            r_qa = self.client.post("/api/ai/chat", json={"query": "Who sang Butta Bomma?", "agentMode": "auto"})
        self.assertEqual(r_qa.status_code, 200)
        b_qa = r_qa.json()
        self.assertTrue(b_qa["grounding_ok"])
        self.assertEqual(b_qa["tracks"], [])
        self.assertIn("Armaan Malik", b_qa["reply"])

        # 2. History mood comparison Q&A should identify sad vs uplifting tracks in recent plays
        self.client.post(
            "/api/ai/history/event",
            json={
                "trackId": "hist-sad-1",
                "title": "Yeh Fitoor Mera (Sad Unplugged)",
                "artists": "Arijit Singh",
                "durationMs": 220000,
                "msPlayed": 180000,
            },
        )
        self.client.post(
            "/api/ai/history/event",
            json={
                "trackId": "hist-good-1",
                "title": "Naatu Naatu Dance Mix",
                "artists": "Rahul Sipligunj",
                "durationMs": 215000,
                "msPlayed": 190000,
            },
        )
        with patch("app.agents.verve_graph._get_gemini_key", return_value=""):
            r_cmp = self.client.post(
                "/api/ai/chat",
                json={"query": "Which songs in my recent plays are sad vs good?", "agentMode": "auto"},
            )
        self.assertEqual(r_cmp.status_code, 200)
        b_cmp = r_cmp.json()
        self.assertTrue(b_cmp["grounding_ok"])
        self.assertIn("Naatu Naatu Dance Mix", b_cmp["reply"])
        self.assertIn("Yeh Fitoor Mera", b_cmp["reply"])

    def test_bad_mood_energetic_and_telugu_web_discovery(self) -> None:
        # Seed recent plays containing a sad Hindi track and an energetic Telugu track
        self.client.post(
            "/api/ai/history/event",
            json={
                "trackId": "recent-sad-hi",
                "title": "Yeh Fitoor Mera",
                "artists": "Arijit Singh",
                "album": "Fitoor",
                "durationMs": 240000,
                "msPlayed": 200000,
            },
        )
        self.client.post(
            "/api/ai/history/event",
            json={
                "trackId": "recent-upbeat-te",
                "title": "Naatu Naatu",
                "artists": "Rahul Sipligunj, Kaala Bhairava",
                "album": "RRR (Telugu)",
                "durationMs": 215000,
                "msPlayed": 190000,
            },
        )

        web_discover_mock = AsyncMock(
            return_value=[
                {
                    "id": "saavn-te-energetic-1",
                    "name": "Ramuloo Ramulaa",
                    "artists": [{"id": "a1", "name": "Anurag Kulkarni", "uri": ""}],
                    "albumName": "Ala Vaikunthapurramuloo",
                    "duration_ms": 280000,
                    "language": "telugu",
                    "source": "saavn",
                    "images": [{"url": "https://example.com/ramuloo.jpg"}],
                },
                {
                    "id": "saavn-eng-upbeat-1",
                    "name": "Can't Stop the Feeling!",
                    "artists": [{"id": "a2", "name": "Justin Timberlake", "uri": ""}],
                    "albumName": "Trolls",
                    "duration_ms": 236000,
                    "language": "english",
                    "source": "saavn",
                    "images": [{"url": "https://example.com/cantstop.jpg"}],
                },
                {
                    "id": "saavn-hi-other-1",
                    "name": "Tum Hi Ho",
                    "artists": [{"id": "a3", "name": "Arijit Singh", "uri": ""}],
                    "albumName": "Aashiqui 2",
                    "duration_ms": 260000,
                    "language": "hindi",
                    "source": "saavn",
                    "images": [{"url": "https://example.com/tumhiho.jpg"}],
                },
            ]
        )

        # Simulate malformed Gemini control character failure to ensure clean recovery and zero error text leak
        broken_llm = MagicMock()
        broken_llm.ainvoke = AsyncMock(side_effect=ValueError("Invalid control character at line 2"))

        with (
            patch("app.agents.verve_graph._get_gemini_key", return_value="fake-key"),
            patch("app.agents.verve_graph.gemini_utils.create_gemini_llm", return_value=broken_llm),
            patch("app.agents.verve_graph.music_service.get_home_feeds", new=AsyncMock(return_value={})),
            patch("app.agents.verve_graph.music_service.search_all", new=AsyncMock(return_value={"tracks": []})),
            patch("app.agents.verve_graph.music_service.discover_web_music", new=web_discover_mock),
        ):
            r_te = self.client.post(
                "/api/ai/chat",
                json={"query": "my mood is too bad can make telugu songs playlist", "agentMode": "auto"},
            )
            self.assertEqual(r_te.status_code, 200)
            b_te = r_te.json()
            self.assertTrue(b_te["grounding_ok"])
            self.assertNotIn("Fallback scorer", b_te["reply"])
            self.assertNotIn("Invalid control character", b_te["reply"])
            te_ids = [t["id"] for t in b_te["tracks"]]
            self.assertIn("saavn-te-energetic-1", te_ids)
            # Explicit Hindi web result must not leak into Telugu playlist
            self.assertNotIn("saavn-hi-other-1", te_ids)

            r_en = self.client.post(
                "/api/ai/chat",
                json={
                    "query": "my mood is too bad and can you give some good energetic music from the web",
                    "agentMode": "auto",
                },
            )
            self.assertEqual(r_en.status_code, 200)
            b_en = r_en.json()
            self.assertTrue(b_en["grounding_ok"])
            en_ids = [t["id"] for t in b_en["tracks"]]
            # Sad recent play must be filtered out when asking for good energetic uplift
            self.assertNotIn("recent-sad-hi", en_ids)
            self.assertIn("saavn-eng-upbeat-1", en_ids)
            web_discover_mock.assert_called()


if __name__ == "__main__":
    unittest.main()
