"""Normalização de texto PT-BR para narração: números, símbolos e espaços."""
from __future__ import annotations

import re

_UNITS = ["zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove",
          "dez", "onze", "doze", "treze", "catorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"]
_TENS = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"]
_HUNDREDS = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos",
             "seiscentos", "setecentos", "oitocentos", "novecentos"]
_SCALES = [("", ""), ("mil", "mil"), ("milhão", "milhões"), ("bilhão", "bilhões"), ("trilhão", "trilhões")]


def _below_1000(n: int) -> str:
    if n == 0:
        return ""
    if n == 100:
        return "cem"
    parts: list[str] = []
    h, rest = divmod(n, 100)
    if h:
        parts.append(_HUNDREDS[h])
    if rest:
        if rest < 20:
            parts.append(_UNITS[rest])
        else:
            t, u = divmod(rest, 10)
            parts.append(_TENS[t] + (f" e {_UNITS[u]}" if u else ""))
    return " e ".join(parts)


def number_to_words(n: int) -> str:
    if n < 0:
        return "menos " + number_to_words(-n)
    if n < 20:
        return _UNITS[n]
    groups: list[int] = []
    while n:
        n, g = divmod(n, 1000)
        groups.append(g)
    words: list[tuple[int, str]] = []
    for i in range(len(groups) - 1, -1, -1):
        g = groups[i]
        if not g:
            continue
        if i == 0:
            words.append((g, _below_1000(g)))
        elif i == 1:
            words.append((g, "mil" if g == 1 else f"{_below_1000(g)} mil"))
        else:
            singular, plural = _SCALES[i]
            words.append((g, f"{_below_1000(g)} {singular if g == 1 else plural}"))
    out = words[0][1]
    for g, w in words[1:]:
        # "mil e quinhentos", "dois mil e trinta", mas "mil cento e dez"
        joiner = " e " if (g < 100 or g % 100 == 0) else " "
        out += joiner + w
    return out


def _decimal(int_part: str, frac: str) -> str:
    whole = number_to_words(int(int_part.replace(".", "")))
    frac = frac.rstrip("0") or "0"
    if len(frac) <= 2:
        return f"{whole} vírgula {number_to_words(int(frac)) if not frac.startswith('0') else ' '.join(_UNITS[int(d)] for d in frac)}"
    return f"{whole} vírgula " + " ".join(_UNITS[int(d)] for d in frac)


_MONEY = re.compile(r"R\$\s?(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{2}))?")
_PERCENT = re.compile(r"(\d+(?:,\d+)?)\s?%")
_DEC = re.compile(r"(?<![\d.,])(\d{1,3}(?:\.\d{3})+|\d+),(\d+)(?![\d,])")
_THOUSANDS = re.compile(r"(?<![\d.,])(\d{1,3}(?:\.\d{3})+)(?![\d.,]*\d)")
_INT = re.compile(r"(?<![\w.,])(\d+)(?![\w])")
_ORD = re.compile(r"\b(\d+)([ºª])")


def _money(m: re.Match[str]) -> str:
    reais = int(m.group(1).replace(".", ""))
    cents = int(m.group(2) or 0)
    text = f"{number_to_words(reais)} {'real' if reais == 1 else 'reais'}"
    if reais >= 1_000_000 and reais % 1_000_000 == 0:
        text = f"{number_to_words(reais)} de reais"
    if cents:
        text += f" e {number_to_words(cents)} {'centavo' if cents == 1 else 'centavos'}"
    return text


_ORD_M = {1: "primeiro", 2: "segundo", 3: "terceiro", 4: "quarto", 5: "quinto", 6: "sexto",
          7: "sétimo", 8: "oitavo", 9: "nono", 10: "décimo"}


def _ordinal(m: re.Match[str]) -> str:
    n = int(m.group(1))
    word = _ORD_M.get(n)
    if not word:
        return m.group(0)
    return word if m.group(2) == "º" else word[:-1] + "a"


def normalize_pt(text: str) -> str:
    t = text.replace(" ", " ")
    t = _MONEY.sub(_money, t)
    t = _PERCENT.sub(lambda m: (_decimal(*m.group(1).split(",")) if "," in m.group(1)
                                else number_to_words(int(m.group(1)))) + " por cento", t)
    t = _ORD.sub(_ordinal, t)
    t = _DEC.sub(lambda m: _decimal(m.group(1), m.group(2)), t)
    t = _THOUSANDS.sub(lambda m: number_to_words(int(m.group(1).replace(".", ""))), t)
    t = _INT.sub(lambda m: number_to_words(int(m.group(1))) if len(m.group(1)) <= 15 else m.group(1), t)
    t = t.replace("&", " e ").replace("+", " mais ")
    t = re.sub(r"\s+", " ", t).strip()
    return t
