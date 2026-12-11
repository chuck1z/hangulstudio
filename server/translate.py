"""Korean <-> English translation through one of three engines, with a disk cache.

- google: Google Translate's free web endpoint. No key, but not an official API.
- deepl:  DeepL's API. Needs DEEPL_API_KEY (free keys end in ":fx").
- argos:  Argos Translate, offline. Needs the argostranslate package and its
          ko->en and en->ko models (see WITH_ARGOS in the Dockerfile).
"""

import asyncio
import functools
import logging
import os
import sqlite3
import time
from contextlib import closing
from pathlib import Path

import aiohttp

log = logging.getLogger("uvicorn.error")

ON_VERCEL = bool(os.environ.get("VERCEL"))
CACHE_DB = Path(os.environ.get("TRANSLATION_CACHE", "/tmp/hangulstudio/translations.sqlite" if ON_VERCEL else "/data/translations/cache.sqlite"))
DEEPL_KEY = os.environ.get("DEEPL_API_KEY", "").strip()
TIMEOUT = aiohttp.ClientTimeout(total=15)
MAX_CACHED = 20000

ENGINES = {
    "google": "Google Translate",
    "deepl": "DeepL",
    "argos": "Argos (offline)",
}


class TranslateError(Exception):
    """A failure worth showing to the learner as it is."""


# ---------- Engines ----------


async def google(text, source, target):
    params = {"client": "gtx", "sl": source, "tl": target, "dt": "t", "q": text}
    async with aiohttp.ClientSession(timeout=TIMEOUT) as session:
        async with session.get("https://translate.googleapis.com/translate_a/single", params=params) as response:
            if response.status != 200:
                raise TranslateError(f"Google Translate answered {response.status}.")
            data = await response.json(content_type=None)
    try:
        return "".join(part[0] for part in data[0] if part and part[0])
    except (TypeError, IndexError) as error:
        raise TranslateError("Google Translate sent a reply this app cannot read.") from error


async def deepl(text, source, target):
    if not DEEPL_KEY:
        raise TranslateError("Set DEEPL_API_KEY to use DeepL.")
    host = "api-free.deepl.com" if DEEPL_KEY.endswith(":fx") else "api.deepl.com"
    body = {"text": [text], "source_lang": source.upper(), "target_lang": "EN-US" if target == "en" else "KO"}
    headers = {"Authorization": f"DeepL-Auth-Key {DEEPL_KEY}"}
    async with aiohttp.ClientSession(timeout=TIMEOUT) as session:
        async with session.post(f"https://{host}/v2/translate", json=body, headers=headers) as response:
            if response.status in (401, 403):
                raise TranslateError("DeepL refused the API key.")
            if response.status == 456:
                raise TranslateError("The DeepL quota for this month is used up.")
            if response.status != 200:
                raise TranslateError(f"DeepL answered {response.status}.")
            data = await response.json()
    return data["translations"][0]["text"]


_argos = {}
_argos_lock = asyncio.Lock()


@functools.cache  # what is installed does not change while the server runs
def argos_status():
    """None when Argos can translate both ways, otherwise the reason it cannot."""
    try:
        import argostranslate.translate as argos  # noqa: PLC0415 - optional dependency
    except ImportError:
        if ON_VERCEL:
            return "Argos runs on your own server only: it is too big for Vercel."
        return "Argos Translate is not installed. Rebuild with WITH_ARGOS=1."
    codes = {lang.code: lang for lang in argos.get_installed_languages()}
    if "ko" not in codes or "en" not in codes:
        return "The Argos Korean models are not installed."
    for source, target in (("ko", "en"), ("en", "ko")):
        if not codes[source].get_translation(codes[target]):
            return f"The Argos {source}→{target} model is not installed."
    return None


def _argos_translate(text, source, target):
    if (source, target) not in _argos:
        import argostranslate.translate as argos  # noqa: PLC0415

        codes = {lang.code: lang for lang in argos.get_installed_languages()}
        _argos[source, target] = codes[source].get_translation(codes[target])
    return _argos[source, target].translate(text)


async def argos(text, source, target):
    reason = argos_status()
    if reason:
        raise TranslateError(reason)
    # The model is not thread-safe and is CPU-bound: one at a time, off the event loop.
    async with _argos_lock:
        return await asyncio.to_thread(_argos_translate, text, source, target)


RUN = {"google": google, "deepl": deepl, "argos": argos}


def available():
    reasons = {
        "google": None,
        "deepl": None if DEEPL_KEY else "Set DEEPL_API_KEY to use DeepL.",
        "argos": argos_status(),
    }
    return [{"id": k, "label": v, "available": reasons[k] is None, "reason": reasons[k]} for k, v in ENGINES.items()]


# ---------- Cache ----------


def _db():
    CACHE_DB.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(CACHE_DB)
    db.execute(
        "CREATE TABLE IF NOT EXISTS translations (engine TEXT, source TEXT, text TEXT, result TEXT, used REAL,"
        " PRIMARY KEY (engine, source, text))"
    )
    return closing(db)


def cached(engine, source, text):
    try:
        with _db() as db, db:
            row = db.execute(
                "SELECT result FROM translations WHERE engine = ? AND source = ? AND text = ?", (engine, source, text)
            ).fetchone()
            if row:
                db.execute(
                    "UPDATE translations SET used = ? WHERE engine = ? AND source = ? AND text = ?",
                    (time.time(), engine, source, text),
                )
            return row[0] if row else None
    except sqlite3.Error as error:
        log.warning("Translation cache unreadable: %s", error)
        return None


def remember(engine, source, text, result):
    try:
        with _db() as db, db:
            db.execute("INSERT OR REPLACE INTO translations VALUES (?,?,?,?,?)", (engine, source, text, result, time.time()))
            db.execute(
                "DELETE FROM translations WHERE rowid IN (SELECT rowid FROM translations ORDER BY used DESC LIMIT -1 OFFSET ?)",
                (MAX_CACHED,),
            )
    except sqlite3.Error as error:
        log.warning("Could not cache a translation: %s", error)


async def translate(text, source, engine):
    target = "en" if source == "ko" else "ko"
    hit = await asyncio.to_thread(cached, engine, source, text)
    if hit is not None:
        return hit, True
    try:
        result = (await RUN[engine](text, source, target)).strip()
    except TranslateError:
        raise
    except Exception as error:  # network failures come in many types
        log.warning("%s translation failed: %r", engine, error)
        raise TranslateError(f"{ENGINES[engine]} could not be reached.") from error
    if not result:
        raise TranslateError(f"{ENGINES[engine]} returned nothing.")
    await asyncio.to_thread(remember, engine, source, text, result)
    return result, False
