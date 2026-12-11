"""HangulStudio server: dictionary search, edge-tts audio and the static web app."""

import asyncio
import hashlib
import json
import logging
import os
import random
import re
import sqlite3
from contextlib import closing
from pathlib import Path

import edge_tts
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from server import translate as translator

ROOT = Path(__file__).resolve().parent.parent
# On Vercel only /tmp is writable, it is lost when an instance stops, and
# Vercel serves web/ itself. Its CDN keeps the answers instead (see CDN_CACHE).
ON_VERCEL = bool(os.environ.get("VERCEL"))
DB_PATH = Path(os.environ.get("DICT_DB", ROOT / "data" / "dictionary.sqlite"))
TTS_DIR = Path(os.environ.get("TTS_CACHE_DIR", "/tmp/hangulstudio/tts" if ON_VERCEL else "/data/tts"))
TTS_CACHE_LIMIT = int(os.environ.get("TTS_CACHE_MB", "100" if ON_VERCEL else "300")) * 1024 * 1024
MAX_TTS_CHARS = 300

# Used when the voice list cannot be fetched.
FALLBACK_VOICES = [
    {"id": "ko-KR-SunHiNeural", "label": "SunHi (female)"},
    {"id": "ko-KR-InJoonNeural", "label": "InJoon (male)"},
]
VOICE_ID = re.compile(r"^ko-KR-[A-Za-z]+Neural$")
HANGUL = re.compile(r"[가-힣ㄱ-ㅣ]")

log = logging.getLogger("uvicorn.error")
app = FastAPI(title="HangulStudio", docs_url="/api/docs", openapi_url="/api/openapi.json")


def connect():
    if not DB_PATH.exists():
        raise HTTPException(503, f"Dictionary database not found at {DB_PATH}.")
    # immutable: the file never changes while the server runs, and the
    # filesystem may be read-only (Vercel), so SQLite needs no locks.
    db = sqlite3.connect(f"{DB_PATH.as_uri()}?mode=ro&immutable=1", uri=True)
    db.row_factory = sqlite3.Row
    return closing(db)


SUMMARY = "e.id, e.word, e.homonym, e.pos, e.level, e.pron, e.gloss, e.forms"
# Words without a level sort after advanced ones.
LEVEL_ORDER = "CASE e.level WHEN 0 THEN 4 ELSE e.level END"


def summary(row):
    out = dict(row)
    out.pop("score", None)
    out.pop("sense", None)
    out["forms"] = json.loads(out["forms"])
    return out


def filters(level, pos):
    sql, args = "", []
    if level:
        sql += " AND e.level = ?"
        args.append(level)
    if pos == "other":
        sql += " AND e.pos NOT IN ('noun','verb','adjective','adverb')"
    elif pos:
        sql += " AND e.pos = ?"
        args.append(pos)
    return sql, args


def normalize_query(q):
    q = " ".join(q.lower().split())
    if HANGUL.search(q):
        return q.replace(" ", ""), True
    return re.sub(r"^(to be |to |be |a |an |the )", "", q), False


@app.get("/api/search")
def search(
    q: str = Query("", max_length=60),
    level: int = Query(0, ge=0, le=3),
    pos: str = Query("", max_length=30),
    offset: int = Query(0, ge=0),
    limit: int = Query(40, ge=1, le=100),
):
    where, where_args = filters(level, pos)
    term, korean = normalize_query(q)
    with connect() as db:
        if not term:
            total = db.execute(f"SELECT COUNT(*) FROM entries e WHERE 1=1{where}", where_args).fetchone()[0]
            rows = db.execute(
                f"SELECT {SUMMARY} FROM entries e WHERE 1=1{where} "
                f"ORDER BY {LEVEL_ORDER}, e.word LIKE '-%', e.word, e.homonym LIMIT ? OFFSET ?",
                [*where_args, limit, offset],
            ).fetchall()
            return {"total": total, "results": [summary(r) for r in rows]}

        upper = term + "\U0010ffff"
        if korean:
            # exact headword, exact conjugated form, headword prefix
            score = "CASE WHEN t.term = :q AND t.kind = 0 THEN 0 WHEN t.term = :q THEN 1 ELSE 2 END"
            match = "t.term >= :q AND t.term < :upper AND (t.kind = 0 OR (t.kind = 1 AND t.term = :q))"
            params = {"q": term, "upper": upper}
        else:
            roman = re.sub(r"[^a-z]", "", term) or "\0"
            score = (
                "CASE WHEN t.kind = 3 AND t.term = :q THEN 0 WHEN t.kind = 2 AND t.term = :r THEN 1 "
                "WHEN t.kind = 4 AND t.term = :q THEN 2 WHEN t.kind = 3 THEN 3 ELSE 4 END"
            )
            match = (
                "((t.term >= :q AND t.term < :upper AND (t.kind = 3 OR (t.kind = 4 AND t.term = :q))) "
                "OR (t.kind = 2 AND t.term >= :r AND t.term < :rupper))"
            )
            params = {"q": term, "upper": upper, "r": roman, "rupper": roman + "\U0010ffff"}

        # Named parameters for the optional filters.
        named = ""
        if level:
            named += " AND e.level = :level"
            params["level"] = level
        if pos == "other":
            named += " AND e.pos NOT IN ('noun','verb','adjective','adverb')"
        elif pos:
            named += " AND e.pos = :pos"
            params["pos"] = pos

        inner = (
            f"SELECT t.entry_id AS id, MIN(({score}) * 1000 + t.sense) AS score "
            f"FROM terms t WHERE {match} GROUP BY t.entry_id"
        )
        total = db.execute(
            f"SELECT COUNT(*) FROM ({inner}) m JOIN entries e ON e.id = m.id WHERE 1=1{named}", params
        ).fetchone()[0]
        rows = db.execute(
            f"SELECT {SUMMARY} FROM ({inner}) m JOIN entries e ON e.id = m.id WHERE 1=1{named} "
            f"ORDER BY e.word LIKE '%-%', m.score / 1000, {LEVEL_ORDER}, m.score % 1000, length(e.word), e.word, e.homonym "
            "LIMIT :limit OFFSET :offset",
            {**params, "limit": limit, "offset": offset},
        ).fetchall()
        return {"total": total, "results": [summary(r) for r in rows]}


@app.get("/api/entry/{entry_id}")
def entry(entry_id: int):
    with connect() as db:
        row = db.execute("SELECT * FROM entries WHERE id = ?", (entry_id,)).fetchone()
    if not row:
        raise HTTPException(404, "No dictionary entry with that id.")
    out = summary(row)
    out["senses"] = json.loads(out["senses"])
    return out


@app.get("/api/lookup")
def lookup(word: str = Query(..., min_length=1, max_length=60)):
    """All entries spelled exactly like this word, most basic level first."""
    with connect() as db:
        rows = db.execute(
            f"SELECT {SUMMARY} FROM entries e WHERE e.word = ? ORDER BY {LEVEL_ORDER}, e.homonym", (word.strip(),)
        ).fetchall()
    return {"results": [summary(r) for r in rows]}


@app.get("/api/random")
def random_words(level: int = Query(1, ge=1, le=3), pos: str = Query("", max_length=30), n: int = Query(10, ge=1, le=100)):
    where, args = filters(level, pos)
    with connect() as db:
        ids = [r[0] for r in db.execute(f"SELECT e.id FROM entries e WHERE e.gloss != ''{where}", args)]
        picked = random.sample(ids, min(n, len(ids)))
        marks = ",".join("?" * len(picked))
        rows = db.execute(f"SELECT {SUMMARY} FROM entries e WHERE e.id IN ({marks})", picked).fetchall()
    results = [summary(r) for r in rows]
    random.shuffle(results)
    return {"results": results}


@app.get("/api/health")
def health():
    with connect() as db:
        count = db.execute("SELECT COUNT(*) FROM entries").fetchone()[0]
        created = db.execute("SELECT value FROM meta WHERE key = 'created'").fetchone()
    return {"ok": True, "entries": count, "dictionaryDate": created[0] if created else ""}


_voices = None


@app.get("/api/voices")
async def voices():
    global _voices
    if _voices is None:
        try:
            found = await asyncio.wait_for(edge_tts.list_voices(), timeout=8)
            korean = [
                {"id": v["ShortName"], "label": f"{v['ShortName'][6:].removesuffix('Neural')} ({v['Gender'].lower()})"}
                for v in found
                if v["Locale"] == "ko-KR" and VOICE_ID.match(v["ShortName"])
            ]
            if korean:
                _voices = sorted(korean, key=lambda v: v["id"] != "ko-KR-SunHiNeural")
        except Exception as error:  # network failures come in many types
            log.warning("Could not fetch the voice list: %s", error)
    return {"voices": _voices or FALLBACK_VOICES}


_in_flight: dict[str, asyncio.Lock] = {}
_synthesis_slots = asyncio.Semaphore(4)


def trim_cache():
    files = sorted(TTS_DIR.glob("*.mp3"), key=lambda p: p.stat().st_mtime)
    size = sum(p.stat().st_size for p in files)
    while files and size > TTS_CACHE_LIMIT:
        oldest = files.pop(0)
        size -= oldest.stat().st_size
        oldest.unlink(missing_ok=True)


async def synthesize(text, voice, rate, path):
    partial = path.with_suffix(".part")
    try:
        async with _synthesis_slots:
            communicate = edge_tts.Communicate(text, voice, rate=f"{rate:+d}%")
            await asyncio.wait_for(communicate.save(str(partial)), timeout=30)
        if partial.stat().st_size == 0:
            raise RuntimeError("empty audio")
        partial.replace(path)
    finally:
        partial.unlink(missing_ok=True)


@app.get("/api/tts")
async def tts(
    text: str = Query(..., min_length=1, max_length=MAX_TTS_CHARS),
    voice: str = Query("ko-KR-SunHiNeural", max_length=60),
    rate: int = Query(0, ge=-50, le=50),
):
    text = " ".join(text.split())
    if not VOICE_ID.match(voice):
        raise HTTPException(422, "Choose a ko-KR voice.")
    if not HANGUL.search(text):
        raise HTTPException(422, "The text has no Korean to read.")

    key = hashlib.sha256(f"{voice}|{rate}|{text}".encode()).hexdigest()
    path = TTS_DIR / f"{key}.mp3"
    if not path.exists():
        TTS_DIR.mkdir(parents=True, exist_ok=True)
        lock = _in_flight.setdefault(key, asyncio.Lock())
        try:
            async with lock:
                if not path.exists():
                    await synthesize(text, voice, rate, path)
                    trim_cache()
        except Exception as error:
            log.warning("edge-tts failed: %r", error)
            raise HTTPException(502, "edge-tts could not produce audio.") from error
        finally:
            _in_flight.pop(key, None)
    else:
        # trim_cache() removes the least recently played clips first.
        try:
            os.utime(path)
        except OSError:
            pass
    return FileResponse(path, media_type="audio/mpeg", headers={"Cache-Control": "public, max-age=604800, s-maxage=31536000"})


MAX_TRANSLATE_CHARS = 1000


@app.get("/api/translate/engines")
def translate_engines():
    return {"engines": translator.available()}


@app.get("/api/translate")
async def translate(
    text: str = Query(..., min_length=1, max_length=MAX_TRANSLATE_CHARS),
    source: str = Query("", pattern="^(|ko|en)$"),
    engine: str = Query("google", pattern="^(google|deepl|argos)$"),
):
    text = text.strip()
    if not text:
        raise HTTPException(422, "Write something to translate.")
    source = source or ("ko" if HANGUL.search(text) else "en")
    try:
        result, hit = await translator.translate(text, source, engine)
    except translator.TranslateError as error:
        raise HTTPException(502, str(error)) from error
    return {"source": source, "target": "en" if source == "ko" else "ko", "engine": engine, "text": result, "cached": hit}


# Seconds a shared cache (Vercel's CDN, or a proxy) may keep each answer.
# The answer depends only on the URL, and the dictionary changes only with a
# new deploy. /api/random and /api/health must stay fresh.
CDN_CACHE = {
    "/api/search": 86400,
    "/api/lookup": 86400,
    "/api/entry/": 86400,
    "/api/voices": 86400,
    "/api/translate": 2592000,
}


@app.middleware("http")
async def cache_headers(request, call_next):
    response = await call_next(request)
    path = request.url.path
    if not path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-cache"
    elif "cache-control" not in response.headers:
        seconds = next((s for p, s in CDN_CACHE.items() if path == p or (p.endswith("/") and path.startswith(p))), 0)
        if request.method == "GET" and response.status_code == 200 and seconds:
            response.headers["Cache-Control"] = f"public, max-age=300, s-maxage={seconds}"
        else:
            response.headers["Cache-Control"] = "no-store"
    return response


if not ON_VERCEL:
    app.mount("/", StaticFiles(directory=ROOT / "web", html=True), name="web")
