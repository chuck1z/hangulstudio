"""Turn the XML dump of the Basic Korean Dictionary (krdict) into SQLite.

usage: python build_dictionary.py <folder with the .xml files> <output.sqlite>
"""

import io
import json
import re
import sqlite3
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

from romanize import romanize

# The dump contains a few control characters that XML does not allow.
CONTROL = re.compile(rb"[\x00-\x08\x0b\x0c\x0e-\x1f]")
HANGUL = re.compile(r"[가-힣]")
POS = {
    "명사": "noun", "동사": "verb", "형용사": "adjective", "부사": "adverb", "관형사": "determiner",
    "접사": "affix", "어미": "ending", "의존 명사": "bound noun", "감탄사": "interjection",
    "조사": "particle", "대명사": "pronoun", "수사": "numeral", "보조 동사": "auxiliary verb",
    "보조 형용사": "auxiliary adjective",
}
UNIT = {"관용구": "idiom", "속담": "proverb", "문법‧표현": "grammar pattern", "구": "phrase"}
LEVEL = {"초급": 1, "중급": 2, "고급": 3}
MAX_EXAMPLES = {"문장": 3, "대화": 1, "구": 2}

# Search term kinds. server/app.py ranks by these.
HEAD, FORM, ROMAN, GLOSS, GLOSS_WORD = range(5)


def feats(element):
    out = {}
    for f in element.findall("feat"):
        out.setdefault(f.get("att"), (f.get("val") or "").strip())
    return out


def gloss_terms(lemma):
    """'(school) open; be founded' -> ['open', 'founded']"""
    lemma = re.sub(r"\([^)]*\)", " ", lemma.lower())
    for part in re.split(r"[;,/]", lemma):
        part = re.sub(r"[^a-z0-9' -]", " ", part)
        part = " ".join(part.split())
        part = re.sub(r"^(to be |to |be |a |an |the )", "", part)
        if part:
            yield part


def read_sense(sense):
    d = feats(sense)
    out = {"koDef": d.get("definition", ""), "en": "", "enDef": "", "ex": []}
    for eq in sense.findall("Equivalent"):
        e = feats(eq)
        if e.get("language") == "영어":
            lemma = e.get("lemma", "")
            out["en"] = "" if lemma.lower().startswith("(no equivalent") else lemma
            out["enDef"] = e.get("definition", "")
    seen = dict.fromkeys(MAX_EXAMPLES, 0)
    for ex in sense.findall("SenseExample"):
        kind, lines = "", []
        for f in ex.findall("feat"):
            if f.get("att") == "type":
                kind = f.get("val")
            elif f.get("att") == "example" and f.get("val"):
                lines.append(f.get("val").strip())
        if lines and kind in seen and seen[kind] < MAX_EXAMPLES[kind]:
            seen[kind] += 1
            out["ex"].append({"type": {"문장": "sentence", "대화": "dialogue", "구": "phrase"}[kind], "lines": lines})
    order = {"sentence": 0, "dialogue": 1, "phrase": 2}
    out["ex"].sort(key=lambda x: order[x["type"]])
    return out


def read_entry(el):
    d = feats(el)
    lemma = el.find("Lemma")
    word = feats(lemma).get("writtenForm", "") if lemma is not None else ""
    if not word:
        return None
    pron, forms = "", []
    for wf in el.findall("WordForm"):
        w = feats(wf)
        if w.get("type") == "발음" and not pron:
            pron = w.get("pronunciation", "")
        elif w.get("type") == "활용" and w.get("writtenForm"):
            short = [feats(r).get("writtenForm", "") for r in wf.findall("FormRepresentation")]
            forms.append([w["writtenForm"], [s for s in short if s]])
    unit = d.get("lexicalUnit", "")
    pos = POS.get(d.get("partOfSpeech", "")) or UNIT.get(unit, "other")
    senses = [read_sense(s) for s in el.findall("Sense")]
    gloss = next((s["en"] for s in senses if s["en"]), "") or next((s["enDef"] for s in senses if s["enDef"]), "")
    return {
        "id": int(el.get("val")),
        "word": word,
        "homonym": int(d.get("homonym_number") or 0),
        "pos": pos,
        "level": LEVEL.get(d.get("vocabularyLevel", ""), 0),
        "pron": pron,
        "gloss": gloss,
        "forms": forms,
        "senses": senses,
    }


def search_terms(entry):
    word = entry["word"]
    yield word.strip("-").replace(" ", ""), HEAD, 0
    for form, short in entry["forms"]:
        for f in [form, *short]:
            yield f.replace(" ", ""), FORM, 0
    if HANGUL.search(word):
        rom = romanize(word, noun=entry["pos"] == "noun")
        yield re.sub(r"[^a-z]", "", rom), ROMAN, 0
    for index, sense in enumerate(entry["senses"]):
        for phrase in gloss_terms(sense["en"]):
            yield phrase, GLOSS, index
            words = phrase.split()
            if len(words) > 1:
                for w in words:
                    if len(w) > 2:
                        yield w, GLOSS_WORD, index


def main(source, target):
    files = sorted(Path(source).glob("*.xml"))
    if not files:
        sys.exit(f"No .xml files in {source}")
    target = Path(target)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.unlink(missing_ok=True)
    db = sqlite3.connect(target)
    db.executescript(
        """
        CREATE TABLE entries (id INTEGER PRIMARY KEY, word TEXT, homonym INTEGER, pos TEXT, level INTEGER,
                              pron TEXT, gloss TEXT, forms TEXT, senses TEXT);
        CREATE TABLE terms (term TEXT, kind INTEGER, sense INTEGER, entry_id INTEGER);
        CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
        """
    )
    count, created = 0, ""
    repeats = {}
    for path in files:
        data = CONTROL.sub(b"", path.read_bytes())
        for _, el in ET.iterparse(io.BytesIO(data)):
            if el.tag == "GlobalInformation":
                created = created or feats(el).get("creationDate", "")
            if el.tag != "LexicalEntry":
                continue
            entry = read_entry(el)
            el.clear()
            if not entry:
                continue
            # Idioms and proverbs reuse the id of the word they belong to. The word,
            # which comes first, keeps it; the others get id * 1000 + n.
            n = repeats.get(entry["id"], 0)
            repeats[entry["id"]] = n + 1
            if n:
                entry["id"] = entry["id"] * 1000 + n
            row = dict(entry, forms=json.dumps(entry["forms"], ensure_ascii=False),
                       senses=json.dumps(entry["senses"], ensure_ascii=False))
            db.execute(
                "INSERT INTO entries VALUES (:id,:word,:homonym,:pos,:level,:pron,:gloss,:forms,:senses)", row
            )
            db.executemany(
                "INSERT INTO terms VALUES (?,?,?,?)",
                {(t, k, s, entry["id"]) for t, k, s in search_terms(entry) if t},
            )
            count += 1
        print(f"{path.name}: {count} entries so far", flush=True)
    db.execute("INSERT INTO meta VALUES ('created', ?)", (created,))
    db.executescript(
        """
        CREATE INDEX terms_term ON terms (term, kind);
        CREATE INDEX entries_word ON entries (word);
        CREATE INDEX entries_browse ON entries (level, pos, word);
        ANALYZE;
        """
    )
    db.commit()
    db.close()
    if count < 40000:
        sys.exit(f"Only {count} entries found, expected over 40000. The source format may have changed.")
    print(f"Wrote {count} entries to {target} (dictionary dated {created})")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
