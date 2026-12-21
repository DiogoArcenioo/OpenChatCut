"""Biblioteca de vozes clonadas: criação a partir de gravações e síntese com checagem."""
from __future__ import annotations

import json
import os
import re
import shutil
import threading
import time
import unicodedata
import uuid
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any, Callable

import numpy as np
import soundfile as sf

from . import audio
from .engines import ASR, TTS, free_memory
from .textnorm import normalize_pt

DATA_DIR = Path(os.environ.get("OCC_VOICE_DATA", Path(__file__).resolve().parent.parent / "data"))
VOICES_DIR = DATA_DIR / "voices"
WORK_SR = 24000
ID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,100}$")
_FS_LOCK = threading.Lock()

Progress = Callable[[str, float, str], None]


# ---------------------------------------------------------------- armazenamento

def _voice_dir(voice_id: str) -> Path:
    if not ID_RE.match(voice_id):
        raise ValueError("Identificador de voz inválido.")
    return VOICES_DIR / voice_id


def _write_json(path: Path, data: Any) -> None:
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def load_voice(voice_id: str) -> dict[str, Any]:
    path = _voice_dir(voice_id) / "voice.json"
    if not path.exists():
        raise KeyError("Voz não encontrada.")
    v = json.loads(path.read_text(encoding="utf-8"))
    st = v.get("settings")
    if isinstance(st, dict) and "longReference" not in st:
        # Vozes criadas antes do ajuste de sotaque guardaram o padrão antigo (0.8).
        if st.get("temperature") == 0.8:
            st["temperature"] = 0.65
        st["longReference"] = True
    return v


def save_voice(voice: dict[str, Any]) -> None:
    with _FS_LOCK:
        _write_json(_voice_dir(voice["id"]) / "voice.json", voice)


def list_voices() -> list[dict[str, Any]]:
    if not VOICES_DIR.exists():
        return []
    out = []
    for d in sorted(VOICES_DIR.iterdir()):
        f = d / "voice.json"
        if f.exists():
            v = json.loads(f.read_text(encoding="utf-8"))
            out.append(public_voice(v, brief=True))
    return sorted(out, key=lambda v: v.get("createdAt", 0), reverse=True)


def public_voice(v: dict[str, Any], brief: bool = False) -> dict[str, Any]:
    data = {k: v.get(k) for k in ("id", "name", "createdAt", "status", "stats", "settings")}
    data["trained"] = bool(v.get("adapter"))
    data["reference"] = {k: v.get("reference", {}).get(k) for k in ("candidateId", "text", "duration", "similarity")}
    if not brief:
        data["candidates"] = [{k: c.get(k) for k in ("id", "text", "duration", "score", "similarity")}
                              for c in v.get("candidates", [])]
    return data


def delete_voice(voice_id: str) -> None:
    d = _voice_dir(voice_id)
    if not d.exists():
        raise KeyError("Voz não encontrada.")
    TTS.forget(str(d))
    shutil.rmtree(d)


def candidate_path(voice_id: str, candidate_id: str) -> Path:
    v = load_voice(voice_id)
    c = next((c for c in v.get("candidates", []) if c["id"] == candidate_id), None)
    if not c:
        raise KeyError("Trecho não encontrado.")
    return _voice_dir(voice_id) / c["file"]


def set_reference(voice_id: str, candidate_id: str, text: str | None) -> dict[str, Any]:
    v = load_voice(voice_id)
    c = next((c for c in v.get("candidates", []) if c["id"] == candidate_id), None)
    if not c:
        raise KeyError("Trecho não encontrado.")
    if text is not None:
        text = text.strip()
        if not text or len(text) > 600:
            raise ValueError("Transcrição da referência inválida.")
        c["text"] = text
    v["reference"] = {"candidateId": c["id"], "file": c["file"], "text": c["text"], "duration": c["duration"],
                      "similarity": c.get("similarity")}
    v["reference"]["version"] = int(time.time() * 1000)
    TTS.forget(str(_voice_dir(voice_id)))
    save_voice(v)
    return public_voice(v)


def update_settings(voice_id: str, settings: dict[str, Any]) -> dict[str, Any]:
    v = load_voice(voice_id)
    cur = v.setdefault("settings", default_settings())
    for key, lo, hi in (("temperature", 0.3, 1.2), ("topP", 0.5, 1.0), ("takes", 1, 5)):
        if key in settings:
            val = float(settings[key])
            if not lo <= val <= hi:
                raise ValueError(f"Valor fora do intervalo: {key}")
            cur[key] = int(val) if key == "takes" else val
    if "verify" in settings:
        cur["verify"] = bool(settings["verify"])
    if "normalizeNumbers" in settings:
        cur["normalizeNumbers"] = bool(settings["normalizeNumbers"])
    if "longReference" in settings:
        cur["longReference"] = bool(settings["longReference"])
    save_voice(v)
    return public_voice(v)


def default_settings() -> dict[str, Any]:
    # 0.65 + referência longa: no teste com frases difíceis em PT foi o que o Whisper
    # julgou mais próximo das gravações reais do narrador (menos "sotaque de gringo").
    return {"temperature": 0.65, "topP": 0.95, "takes": 3, "verify": True, "normalizeNumbers": True,
            "longReference": True}


LONG_REF_SECONDS = 22.0
LONG_REF_GAP = 0.35


def long_reference(v: dict[str, Any], vdir: Path) -> tuple[str, str]:
    """Junta o trecho de referência escolhido com os melhores candidatos (~22 s).

    Com mais fala de exemplo o modelo copia melhor a pronúncia e a prosódia do narrador.
    O arquivo fica em cache e é refeito quando a referência escolhida muda.
    """
    ref = v["reference"]
    cached = v.get("longReference") or {}
    if cached.get("version") == ref.get("version") and (vdir / str(cached.get("file", ""))).exists():
        return str(vdir / cached["file"]), cached["text"]
    by_id = {c["id"]: c for c in v.get("candidates", [])}
    first = by_id.get(ref.get("candidateId"))
    rest = sorted((c for c in by_id.values() if c is not first and c["duration"] <= 10),
                  key=lambda c: (not c.get("narration"), len(FILLERS.findall(c["text"])) > 1, -(c.get("similarity") or 0)))
    parts: list[np.ndarray] = []
    texts: list[str] = []
    total = 0.0
    sr = WORK_SR
    for c in ([first] if first else []) + rest:
        wav, sr = sf.read(str(vdir / c["file"]), dtype="float32")
        if parts:
            parts.append(np.zeros(int(sr * LONG_REF_GAP), np.float32))
        parts.append(wav.reshape(-1) if wav.ndim == 1 else wav.mean(axis=1))
        texts.append(c["text"].strip())
        total += c["duration"]
        if total >= LONG_REF_SECONDS:
            break
    if len(texts) < 2:  # poucos trechos: a referência curta já é tudo o que há
        return str(vdir / ref["file"]), ref["text"]
    sf.write(str(vdir / "ref_long.wav"), np.concatenate(parts), sr)
    v["longReference"] = {"file": "ref_long.wav", "text": " ".join(texts), "version": ref.get("version"),
                          "duration": round(total + LONG_REF_GAP * (len(texts) - 1), 2)}
    save_voice(v)
    return str(vdir / "ref_long.wav"), v["longReference"]["text"]


# ---------------------------------------------------------------- criação

FILLERS = re.compile(r"\b(tipo|né|sabe|cara|assim|tá|daí|ah|é\.\.\.|entendeu|digamos|sei lá|mano)\b|\.\.\.", re.IGNORECASE)


def plausible_text(text: str, duration: float) -> bool:
    """O Whisper inventa frases em respiros e cliques ("Obrigado.", "E aí E aí E aí…")."""
    words = text.lower().split()
    if len(words) < 3 or not 6 <= len(text) / max(duration, 0.1) <= 24:
        return False
    return len(words) < 8 or len(set(words)) / len(words) > 0.4


def _score(seg: dict[str, Any], median_db: float, for_reference: bool) -> float:
    m = seg["metrics"]
    d = seg["duration"]
    words = len(seg["text"].split())
    wps = words / max(d, 0.1)
    s = min(m["snr"], 55.0)
    s -= m["clip"] * 4000
    s -= max(0.0, m["maxSilence"] - 0.6) * 25
    s -= abs(m["speechDb"] - median_db) * 0.8
    if not 1.8 <= wps <= 4.2:
        s -= 12
    text = seg["text"]
    if text[:1].isupper() and text.rstrip().endswith((".", "!", "?")):
        s += 4
    if for_reference:
        s -= abs(d - 9.0) * 1.6
        s -= len(FILLERS.findall(text)) * 5  # vícios de conversa na referência passariam para a narração
    return round(float(s), 2)


TEST_LINES = [
    "Naquela noite, o sertão inteiro ficou em silêncio.",
    "Mas ninguém imaginava o que estava prestes a acontecer, e o medo tomou conta da vila.",
]


def _composite_refs(usable: list[dict[str, Any]], sources: list[np.ndarray]) -> list[dict[str, Any]]:
    """Referências mais longas (9–14 s): duas falas vizinhas com a pausa natural entre elas."""
    ordered = sorted(usable, key=lambda s: (s["src"], s["span"][0]))
    pairs = []
    for a, b in zip(ordered, ordered[1:]):
        if a["src"] != b["src"]:
            continue
        start, end = a["span"][0], b["span"][1]
        dur = (end - start) / WORK_SR
        gap = (b["span"][0] - a["span"][1]) / WORK_SR
        if 9 <= dur <= 14 and gap < 1.2:
            pairs.append({"audio": audio.tighten_pauses(sources[a["src"]][start:end], WORK_SR), "text": f"{a['text']} {b['text']}",
                          "duration": dur, "score": round((a["score"] + b["score"]) / 2, 2)})
    return sorted(pairs, key=lambda p: p["score"], reverse=True)[:4]


def _voice_centroid(usable: list[dict[str, Any]]) -> np.ndarray:
    picks = sorted(usable, key=lambda s: s["duration"], reverse=True)[:60]
    embs = [TTS.speaker_embedding(s["audio"], WORK_SR) for s in picks]
    c = np.mean(embs, axis=0)
    return (c / (np.linalg.norm(c) + 1e-9)).astype(np.float32)


def _similarity(wav: np.ndarray, sr: int, centroid: np.ndarray | None) -> float:
    if centroid is None or len(wav) < sr * 0.5:
        return 0.0
    return float(np.dot(TTS.speaker_embedding(wav, sr), centroid))


def _rank_candidates(vdir: Path, candidates: list[dict[str, Any]], centroid: np.ndarray, progress: Progress) -> None:
    for n, c in enumerate(candidates):
        progress("rank", 78 + 15 * n / len(candidates),
                 f"Testando qual trecho soa mais igual à voz original ({n + 1} de {len(candidates)})…")
        sims, intel = [], []
        for k, line in enumerate(TEST_LINES):
            wav, sr = TTS.generate(line, str(vdir / c["file"]), c["text"], seed=11 + k)
            wav = audio.trim_silence(wav, sr, keep=0.05, rel_db=32)
            sims.append(_similarity(wav, sr, centroid))
            intel.append(intelligibility(line, ASR.transcribe(audio.resample(wav, sr, 16000))))
        c["similarity"] = round(float(np.mean(sims)), 4)
        c["intelligibility"] = round(float(np.mean(intel)), 3)
        c["rank"] = c["similarity"] - max(0.0, 0.92 - c["intelligibility"]) * 0.6
    candidates.sort(key=lambda c: c["rank"], reverse=True)


def build_voice(job_id: str, name: str, files: list[str], progress: Progress) -> str:
    voice_id = uuid.uuid4().hex[:16]
    vdir = _voice_dir(voice_id)
    (vdir / "segments").mkdir(parents=True, exist_ok=True)
    (vdir / "candidates").mkdir(exist_ok=True)
    voice: dict[str, Any] = {"id": voice_id, "name": name, "createdAt": int(time.time() * 1000),
                             "status": "building", "jobId": job_id, "settings": default_settings()}
    save_voice(voice)
    try:
        # 1) Decodifica e limpa (remove ronco grave e chiado, depois nivela).
        sources: list[np.ndarray] = []
        for i, f in enumerate(files):
            progress("decode", 2 + 8 * i / max(1, len(files)), f"Lendo gravação {i + 1} de {len(files)}…")
            clean = audio.denoise(audio.decode(f, WORK_SR, "highpass=f=70"), WORK_SR)
            sources.append(audio.apply_filters(clean, WORK_SR, "loudnorm=I=-20:TP=-2:LRA=11"))
        total_sec = sum(len(s) for s in sources) / WORK_SR
        if total_sec < 20:
            raise ValueError("Áudio muito curto: envie pelo menos 1 minuto de fala (ideal: 30 min).")

        # 2) Corta nas pausas naturais e transcreve cada trecho.
        segments: list[dict[str, Any]] = []
        done = 0.0
        for i, src in enumerate(sources):
            spans = audio.speech_segments(src, WORK_SR)
            label = f"gravação {i + 1} de {len(sources)}"
            for k in range(0, len(spans), 32):
                progress("transcribe", 10 + 60 * (done + spans[k][0] / WORK_SR) / total_sec,
                         f"Transcrevendo {label} ({k + 1}–{min(k + 32, len(spans))} de {len(spans)} trechos)…")
                batch = spans[k:k + 32]
                clips = [src[a:b] for a, b in batch]
                texts = ASR.transcribe_batch([audio.resample(c, WORK_SR, 16000) for c in clips])
                for (a, b), seg, text in zip(batch, clips, texts):
                    text = re.sub(r"\s+", " ", text).strip()
                    if len(text) < 3:
                        continue
                    segments.append({"audio": seg, "text": text, "duration": len(seg) / WORK_SR,
                                     "src": i, "span": (a, b),
                                     "metrics": audio.quality_metrics(seg, WORK_SR)})
            done += len(src) / WORK_SR
        if not segments:
            raise ValueError("Não encontrei fala nas gravações.")

        # 3) Filtra, pontua e salva o conjunto de treino + candidatos a referência.
        progress("select", 72, "Escolhendo os trechos mais limpos…")
        median_db = float(np.median([s["metrics"]["speechDb"] for s in segments]))
        usable = [s for s in segments if s["metrics"]["clip"] < 0.003 and s["metrics"]["snr"] > 18
                  and 2.0 <= s["duration"] <= 20 and plausible_text(s["text"], s["duration"])]
        for s in usable:
            s["audio"] = audio.tighten_pauses(s["audio"], WORK_SR)
            s["duration"] = len(s["audio"]) / WORK_SR
        for s in usable:
            s["score"] = _score(s, median_db, for_reference=False)
            s["refScore"] = _score(s, median_db, for_reference=True)
        singles = sorted([s for s in usable if 5 <= s["duration"] <= 12.5], key=lambda s: s["refScore"], reverse=True)[:6]
        if not singles:
            singles = sorted(usable, key=lambda s: s["refScore"], reverse=True)[:5]
        if not singles:
            raise ValueError("As gravações têm muito ruído ou distorção. Grave em ambiente silencioso, sem estourar o volume.")
        refs = [{"audio": s["audio"], "text": s["text"], "duration": s["duration"], "score": s["refScore"]} for s in singles]
        refs += _composite_refs(usable, sources)

        candidates = []
        for n, s in enumerate(refs):
            cid = f"c{n + 1}"
            fname = f"candidates/{cid}.wav"
            clip = audio.fade(audio.trim_silence(s["audio"], WORK_SR, keep=0.1), WORK_SR, 8)
            audio.write_wav(str(vdir / fname), clip, WORK_SR)
            candidates.append({"id": cid, "file": fname, "text": s["text"], "duration": round(len(clip) / WORK_SR, 2),
                               "score": s["score"]})

        # Impressão digital média da voz original (todas as falas úteis).
        progress("fingerprint", 76, "Medindo a identidade da voz original…")
        centroid = _voice_centroid(usable)
        np.save(vdir / "speaker.npy", centroid)

        # Testa cada candidato: gera frases e mede o quanto soam como a voz original.
        _rank_candidates(vdir, candidates, centroid, progress)

        progress("dataset", 94, "Separando o conjunto para treino…")
        lines = []
        for n, s in enumerate(sorted(usable, key=lambda s: s["score"], reverse=True)):
            fname = f"segments/s{n + 1:04d}.wav"
            audio.write_wav(str(vdir / fname), s["audio"], WORK_SR)
            lines.append(json.dumps({"audio": str(vdir / fname), "text": s["text"], "source": s["src"],
                                     "ref_audio": str(vdir / candidates[0]["file"])}, ensure_ascii=False))
        (vdir / "dataset.jsonl").write_text("\n".join(lines), encoding="utf-8")

        voice.update({
            "status": "ready",
            "candidates": candidates,
            "reference": {"candidateId": candidates[0]["id"], "file": candidates[0]["file"],
                          "text": candidates[0]["text"], "duration": candidates[0]["duration"],
                          "similarity": candidates[0].get("similarity"),
                          "version": int(time.time() * 1000)},
            "stats": {"totalMinutes": round(total_sec / 60, 1), "segments": len(segments),
                      "usableSegments": len(usable),
                      "usableMinutes": round(sum(s["duration"] for s in usable) / 60, 1)},
        })
        save_voice(voice)

        free_memory()
        progress("done", 100, "Voz pronta.")
        return voice_id
    except Exception:
        voice["status"] = "error"
        save_voice(voice)
        raise


# ---------------------------------------------------------------- síntese

def _words(text: str) -> list[str]:
    t = unicodedata.normalize("NFKD", normalize_pt(text).lower())
    t = "".join(ch for ch in t if not unicodedata.combining(ch))
    return re.findall(r"[a-z0-9]+", t)


def intelligibility(expected: str, heard: str) -> float:
    a, b = _words(expected), _words(heard)
    if not a:
        return 1.0
    return SequenceMatcher(None, a, b, autojunk=False).ratio()


def split_for_tts(text: str, limit: int = 220) -> list[str]:
    """Trechos de até ~15 s de fala, cortados em fim de frase (ou vírgula, se preciso)."""
    sentences = [x.strip() for x in re.split(r"(?<=[.!?…])\s+", text.strip()) if x.strip()]
    pieces: list[str] = []
    for sent in sentences:
        if len(sent) <= limit:
            pieces.append(sent)
            continue
        cur = ""
        for part in re.split(r"(?<=[,;:])\s+", sent):
            if cur and len(cur) + 1 + len(part) > limit:
                pieces.append(cur)
                cur = part
            else:
                cur = f"{cur} {part}".strip()
        while len(cur) > limit:  # frase sem pontuação nenhuma
            cut = cur.rfind(" ", 0, limit)
            cut = cut if cut > 40 else limit
            pieces.append(cur[:cut].strip())
            cur = cur[cut:].strip()
        if cur:
            pieces.append(cur)
    chunks: list[str] = []
    for piece in pieces:  # junta frases curtas: a entonação entre elas fica mais natural
        if chunks and len(chunks[-1]) + 1 + len(piece) <= limit:
            chunks[-1] = f"{chunks[-1]} {piece}"
        else:
            chunks.append(piece)
    return chunks or [text.strip()]


def _load_centroid(vdir: Path) -> np.ndarray | None:
    f = vdir / "speaker.npy"
    return np.load(f) if f.exists() else None


def synthesize(voice_id: str, text: str, speed: float = 1.0, pause_ms: int = 0,
               takes: int | None = None) -> tuple[bytes, dict[str, Any]]:
    v = load_voice(voice_id)
    if v.get("status") != "ready":
        raise ValueError("A voz ainda não está pronta.")
    settings = {**default_settings(), **v.get("settings", {})}
    ref = v["reference"]
    vdir = _voice_dir(voice_id)
    ref_path, ref_text = (long_reference(v, vdir) if settings.get("longReference", True)
                          else (str(vdir / ref["file"]), ref["text"]))
    centroid = _load_centroid(vdir)
    target_sim = float(ref.get("similarity") or 0.0)
    spoken = normalize_pt(text) if settings["normalizeNumbers"] else text.strip()
    n_takes = max(1, min(5, int(takes or settings["takes"])))
    verify = bool(settings["verify"])
    gen: dict[str, Any] = {"temperature": float(settings["temperature"]), "top_p": float(settings["topP"])}
    adapter = vdir / str(v.get("adapter") or "-")
    if adapter.is_file():  # voz treinada com todas as gravações (train_voice.py)
        gen["adapter"] = str(adapter)

    parts: list[np.ndarray] = []
    intel_scores: list[float] = []
    sims: list[float] = []
    heard_all: list[str] = []
    total_takes = 0
    sr = 24000
    base_seed = int.from_bytes(os.urandom(4), "little")
    chunks = split_for_tts(spoken)
    for c_idx, chunk in enumerate(chunks):
        best: tuple[float, np.ndarray, float, float, str] | None = None
        for i in range(n_takes):
            total_takes += 1
            wav, sr = TTS.generate(chunk, ref_path, ref_text, seed=base_seed + c_idx * 101 + i, **gen)
            wav = audio.trim_silence(wav, sr, keep=0.05, rel_db=32)
            if not verify:
                best = (1.0, wav, 1.0, 0.0, "")
                break
            heard = ASR.transcribe(audio.resample(wav, sr, 16000))
            intel = intelligibility(chunk, heard)
            cps = len(chunk) / max(len(wav) / sr, 0.1)
            if cps < 5 or cps > 28:  # balbucio longo ou frase cortada
                intel *= 0.5
            sim = _similarity(wav, sr, centroid)
            combined = intel * 0.6 + sim * 0.4 if centroid is not None else intel
            if best is None or combined > best[0]:
                best = (combined, wav, intel, sim, heard)
            if intel >= 0.93 and (centroid is None or sim >= target_sim - 0.03):
                break
        assert best is not None
        _, wav, intel, sim, heard = best
        if parts:  # pausa de emenda no ritmo do narrador: maior entre frases, curta numa vírgula
            prev_end = chunks[c_idx - 1].rstrip()[-1:]
            gap = 0.34 if prev_end in ".!?…" else 0.2
            parts.append(np.zeros(int(sr * gap), dtype=np.float32))
        parts.append(audio.normalize(wav, sr, target_db=-19.0))
        intel_scores.append(intel)
        sims.append(sim)
        heard_all.append(heard)
    free_memory()  # devolve memória da GPU: a placa também desenha a tela
    wav = np.concatenate(parts)
    wav = audio.atempo(wav, sr, speed)
    wav = audio.fade(wav, sr, 6)
    if pause_ms > 0:
        wav = np.concatenate([wav, np.zeros(int(sr * pause_ms / 1000), dtype=np.float32)])
    return audio.wav_bytes(wav, sr), {
        "score": round(min(intel_scores), 3), "similarity": round(float(np.mean(sims)), 4),
        "heard": " ".join(heard_all), "takes": total_takes, "chunks": len(intel_scores),
        "sampleRate": sr, "spokenText": spoken,
    }
