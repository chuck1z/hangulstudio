"""Revised Romanization of Korean, with the common sound changes.

web/js/hangul.js has the same algorithm. tests/ checks that the two agree.
"""

CHO = ["g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "", "j", "jj", "ch", "k", "t", "p", "h"]
JUNG = ["a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "wo", "we", "wi", "yu", "eu", "ui", "i"]
# Sound of each final consonant at the end of a syllable.
CODA = ["", "k", "k", "k", "n", "n", "n", "t", "l", "k", "m", "l", "l", "l", "p", "l", "m", "p", "p", "t", "t", "ng", "t", "t", "k", "t", "p", "t"]
# Final consonant before a vowel: (what stays, what moves to the next syllable).
LIAISON = {
    1: ("", "g"), 2: ("", "kk"), 3: ("k", "s"), 4: ("", "n"), 5: ("n", "j"), 6: ("", "n"), 7: ("", "d"),
    8: ("", "r"), 9: ("l", "g"), 10: ("l", "m"), 11: ("l", "b"), 12: ("l", "s"), 13: ("l", "t"), 14: ("l", "p"),
    15: ("", "r"), 16: ("", "m"), 17: ("", "b"), 18: ("p", "s"), 19: ("", "s"), 20: ("", "ss"), 22: ("", "j"),
    23: ("", "ch"), 24: ("", "k"), 25: ("", "t"), 26: ("", "p"), 27: ("", ""),
}


def _split(ch):
    code = ord(ch) - 0xAC00
    if not 0 <= code < 11172:
        return None
    return [code // 588, (code % 588) // 28, code % 28]


def romanize(text, noun=False):
    parts = [_split(c) for c in text]
    onset = [CHO[p[0]] if p else "" for p in parts]
    coda = [CODA[p[2]] if p else "" for p in parts]

    for i in range(len(text) - 1):
        a, b = parts[i], parts[i + 1]
        if not a or not b or not a[2]:
            continue
        jong, cho, jung = a[2], b[0], b[1]
        if cho == 11:  # next syllable starts with a vowel
            stay, move = LIAISON.get(jong, (coda[i], ""))
            if jung == 20 and jong == 7:
                move = "j"
            elif jung == 20 and jong == 25:
                move = "ch"
            coda[i], onset[i + 1] = stay, move
        elif jong in (27, 6, 15) and cho in (0, 3, 12):  # ㅎ + ㄱ ㄷ ㅈ
            coda[i] = {27: "", 6: "n", 15: "l"}[jong]
            onset[i + 1] = {0: "k", 3: "t", 12: "ch"}[cho]
        elif cho == 18 and not noun and jong in (1, 7, 17, 22, 9, 11):  # ㄱ ㄷ ㅂ ㅈ + ㅎ
            stay, move = {1: ("", "k"), 7: ("", "t"), 17: ("", "p"), 22: ("", "ch"), 9: ("l", "k"), 11: ("l", "p")}[jong]
            coda[i], onset[i + 1] = stay, move
        elif cho in (2, 6):  # before ㄴ ㅁ
            if coda[i] == "l" and cho == 2:
                onset[i + 1] = "l"
            else:
                coda[i] = {"k": "ng", "t": "n", "p": "m"}.get(coda[i], coda[i])
        elif cho == 5:  # before ㄹ
            if coda[i] in ("l", "n"):
                coda[i], onset[i + 1] = "l", "l"
            else:
                coda[i] = {"k": "ng", "p": "m", "t": "n"}.get(coda[i], coda[i])
                onset[i + 1] = "n"

    return "".join(onset[i] + JUNG[p[1]] + coda[i] if p else text[i] for i, p in enumerate(parts))
