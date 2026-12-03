"""Automated English lyric translation & Indic/multilingual romanization for Verve."""

import asyncio
import json
import os
import re
from typing import Any, Dict, List, Optional, Tuple

import httpx
from langchain_google_genai import ChatGoogleGenerativeAI

_NON_LATIN_RE = re.compile(r"[^\x00-\x7F\u00C0-\u024F\u2000-\u206F]")

# Unicode block ranges -> ISO language codes for accurate translation routing
_SCRIPT_RANGES: Tuple[Tuple[int, int, str], ...] = (
    (0x0C00, 0x0C7F, "te"),     # Telugu
    (0x0900, 0x097F, "hi"),     # Devanagari (Hindi / Marathi)
    (0x0B80, 0x0BFF, "ta"),     # Tamil
    (0x0C80, 0x0CFF, "kn"),     # Kannada
    (0x0D00, 0x0D7F, "ml"),     # Malayalam
    (0x0980, 0x09FF, "bn"),     # Bengali
    (0x0A80, 0x0AFF, "gu"),     # Gujarati
    (0x0A00, 0x0A7F, "pa"),     # Punjabi (Gurmukhi)
    (0xAC00, 0xD7AF, "ko"),     # Korean Hangul
    (0x3040, 0x30FF, "ja"),     # Japanese Hiragana/Katakana
    (0x4E00, 0x9FFF, "zh-CN"),  # CJK Han
    (0x0600, 0x06FF, "ar"),     # Arabic
    (0x0400, 0x04FF, "ru"),     # Cyrillic
)

# Brahmic Indic block bases (standard ISCII layout in Unicode)
_INDIC_BASES = (0x0900, 0x0980, 0x0A00, 0x0A80, 0x0B80, 0x0C00, 0x0C80, 0x0D00)

_INDEP_VOWELS: Dict[int, str] = {
    0x05: "a", 0x06: "aa", 0x07: "i", 0x08: "ee", 0x09: "u", 0x0A: "oo",
    0x0B: "ri", 0x0E: "e", 0x0F: "e", 0x10: "ai", 0x12: "o", 0x13: "o", 0x14: "au",
}

_MATRAS: Dict[int, str] = {
    0x3E: "aa", 0x3F: "i", 0x40: "ee", 0x41: "u", 0x42: "oo", 0x43: "ri",
    0x46: "e", 0x47: "e", 0x48: "ai", 0x4A: "o", 0x4B: "o", 0x4C: "au",
}

_CONSONANTS: Dict[int, str] = {
    0x15: "k", 0x16: "kh", 0x17: "g", 0x18: "gh", 0x19: "ng",
    0x1A: "ch", 0x1B: "chh", 0x1C: "j", 0x1D: "jh", 0x1E: "ny",
    0x1F: "t", 0x20: "th", 0x21: "d", 0x22: "dh", 0x23: "n",
    0x24: "t", 0x25: "th", 0x26: "d", 0x27: "dh", 0x28: "n", 0x29: "n",
    0x2A: "p", 0x2B: "ph", 0x2C: "b", 0x2D: "bh", 0x2E: "m",
    0x2F: "y", 0x30: "r", 0x31: "r", 0x32: "l", 0x33: "l", 0x34: "zh",
    0x35: "v", 0x36: "sh", 0x37: "sh", 0x38: "s", 0x39: "h",
}

_NUKTA_MAP: Dict[int, str] = {
    0x58: "q", 0x59: "kh", 0x5A: "gh", 0x5B: "z", 0x5C: "d", 0x5D: "dh", 0x5E: "f", 0x5F: "y",
}


def has_non_latin(text: str) -> bool:
    return bool(_NON_LATIN_RE.search(text or ""))


def detect_script_lang(text: str) -> Optional[str]:
    counts: Dict[str, int] = {}
    for ch in text or "":
        cp = ord(ch)
        for start, end, lang in _SCRIPT_RANGES:
            if start <= cp <= end:
                counts[lang] = counts.get(lang, 0) + 1
                break
    if not counts:
        return None
    return max(counts.items(), key=lambda kv: kv[1])[0]


def romanize_indic(text: str) -> str:
    """Zero-dependency phonetic Latin transliteration across Indian Brahmic scripts."""
    if not text:
        return ""
    out: List[str] = []
    n = len(text)
    i = 0
    while i < n:
        ch = text[i]
        cp = ord(ch)
        block = (cp // 0x80) * 0x80
        if block not in _INDIC_BASES:
            out.append(ch)
            i += 1
            continue

        off = cp - block
        next_off = -1
        if i + 1 < n:
            ncp = ord(text[i + 1])
            if (ncp // 0x80) * 0x80 == block:
                next_off = ncp - block

        if off in _INDEP_VOWELS:
            out.append(_INDEP_VOWELS[off])
            i += 1
        elif off in _CONSONANTS or off in _NUKTA_MAP:
            cons = _NUKTA_MAP.get(off) or _CONSONANTS[off]
            if next_off == 0x3C and i + 2 < n:  # skip nukta marker
                i += 1
                ncp = ord(text[i + 1])
                next_off = (ncp - block) if ((ncp // 0x80) * 0x80 == block) else -1
                if cons == "ph":
                    cons = "f"
                elif cons == "j":
                    cons = "z"
                elif cons == "k":
                    cons = "q"
            out.append(cons)
            if next_off == 0x4D:  # virama/halant strips inherent 'a'
                i += 2
            elif next_off in _MATRAS:
                out.append(_MATRAS[next_off])
                i += 2
            else:
                # Word-final schwa deletion lightly skipped if end-of-word & longer token in Hindi
                is_word_end = i + 1 >= n or not text[i + 1].isalpha()
                if block != 0x0900 or not is_word_end or len(out) == 1:
                    out.append("a")
                i += 1
        elif off in _MATRAS:
            out.append(_MATRAS[off])
            i += 1
        elif off == 0x01 or off == 0x02:
            out.append("n")
            i += 1
        elif off == 0x03:
            out.append("h")
            i += 1
        elif off == 0x64:
            out.append(".")
            i += 1
        elif off == 0x65:
            out.append("..")
            i += 1
        elif off in (0x3C, 0x4D):
            i += 1
        else:
            i += 1

    cleaned = "".join(out)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned.capitalize() if cleaned else ""


async def _translate_with_gemini(
    unique_lines: List[str], src_lang: str
) -> Optional[Tuple[Dict[str, str], Dict[str, str]]]:
    api_key = (os.getenv("GOOGLE_API_KEY") or os.getenv("GEMINI_API_KEY") or "").strip()
    if not api_key or not unique_lines:
        return None
    try:
        llm = ChatGoogleGenerativeAI(
            model="gemini-2.5-flash",
            google_api_key=api_key,
            temperature=0.1,
            timeout=15,
        )
        prompt = (
            f"Translate and phonetically romanize these {src_lang} song lyrics into natural English.\n"
            "Return ONLY valid JSON array of objects in exact input order, each with keys "
            "\"english\" and \"romanized\".\n\n"
            f"Lines JSON:\n{json.dumps(unique_lines, ensure_ascii=False)}"
        )
        msg = await llm.ainvoke(prompt)
        raw = str(msg.content or "").strip()
        if raw.startswith("```"):
            raw = raw.strip("`").lstrip("json").strip()
        items = json.loads(raw)
        if not isinstance(items, list) or len(items) != len(unique_lines):
            return None
        en_map: Dict[str, str] = {}
        rom_map: Dict[str, str] = {}
        for orig, item in zip(unique_lines, items):
            if isinstance(item, dict):
                en = str(item.get("english") or "").strip()
                rom = str(item.get("romanized") or "").strip()
                if en:
                    en_map[orig] = en
                if rom:
                    rom_map[orig] = rom
        return en_map, rom_map
    except Exception:
        return None


async def _translate_batch_mymemory(
    client: httpx.AsyncClient, batch: List[str], src_lang: str
) -> Dict[str, str]:
    joined = "\n".join(batch)
    try:
        resp = await client.get(
            "https://api.mymemory.translated.net/get",
            params={"q": joined, "langpair": f"{src_lang}|en"},
        )
        if resp.status_code == 200:
            translated = str(resp.json().get("responseData", {}).get("translatedText") or "").strip()
            split_lines = [ln.strip() for ln in translated.splitlines() if ln.strip()]
            if len(split_lines) == len(batch):
                return {orig: tr for orig, tr in zip(batch, split_lines) if tr}
    except Exception:
        pass

    # Fallback: per-line requests if multi-line split count differed
    out: Dict[str, str] = {}
    for line in batch:
        try:
            r = await client.get(
                "https://api.mymemory.translated.net/get",
                params={"q": line[:420], "langpair": f"{src_lang}|en"},
            )
            if r.status_code == 200:
                tr = str(r.json().get("responseData", {}).get("translatedText") or "").strip()
                if tr and tr.upper() != line.upper():
                    out[line] = tr
        except Exception:
            continue
    return out


async def translate_lines_to_english(lines: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Enrich non-English lyric lines with English translation + sing-along romanization."""
    if not lines:
        return lines

    non_latin_unique: List[str] = []
    seen: set[str] = set()
    for ln in lines:
        w = str(ln.get("words") or "").strip()
        if w and has_non_latin(w) and w not in seen:
            seen.add(w)
            non_latin_unique.append(w)

    if not non_latin_unique:
        return lines

    sample_text = " ".join(non_latin_unique[:20])
    src_lang = detect_script_lang(sample_text) or "hi"

    english_map: Dict[str, str] = {}
    roman_map: Dict[str, str] = {}

    gem_res = await _translate_with_gemini(non_latin_unique[:60], src_lang)
    if gem_res:
        english_map, roman_map = gem_res

    missing_for_en = [txt for txt in non_latin_unique[:60] if txt not in english_map]
    if missing_for_en:
        batches: List[List[str]] = []
        cur: List[str] = []
        cur_len = 0
        for txt in missing_for_en:
            add_len = len(txt) + 1
            if cur and (cur_len + add_len > 380 or len(cur) >= 8):
                batches.append(cur)
                cur = []
                cur_len = 0
            cur.append(txt[:380])
            cur_len += len(txt[:380]) + 1
        if cur:
            batches.append(cur)

        async with httpx.AsyncClient(timeout=6.5) as client:
            batch_results = await asyncio.gather(
                *[_translate_batch_mymemory(client, b, src_lang) for b in batches[:8]],
                return_exceptions=True,
            )
            for res in batch_results:
                if isinstance(res, dict):
                    english_map.update(res)

    enriched: List[Dict[str, Any]] = []
    for ln in lines:
        orig = str(ln.get("words") or "").strip()
        t_ms = int(ln.get("timeMs") or 0)
        if not orig or not has_non_latin(orig):
            enriched.append({"timeMs": t_ms, "words": orig})
            continue

        rom = roman_map.get(orig) or romanize_indic(orig) or orig
        eng = english_map.get(orig) or ""
        # Always guarantee English-readable primary text (`words`), falling back to phonetic Latin script
        primary = eng if (eng and not has_non_latin(eng)) else (rom if not has_non_latin(rom) else eng or orig)
        enriched.append(
            {
                "timeMs": t_ms,
                "words": primary,
                "english": eng or primary,
                "romanized": rom,
                "original": orig,
            }
        )
    return enriched
