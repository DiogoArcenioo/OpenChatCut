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
    return json.loads(path.read_text(encoding="utf-8"))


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
    data["reference"] = {k: v.get("reference", {}).get(k) for k in ("candidateId", "text", "duration")}
    if not brief:
        data["candidates"] = [{k: c[k] for k in ("id", "text", "duration", "score")} for c in v.get("candidates", [])]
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
    v["reference"] = {"candidateId": c["id"], "file": c["file"], "text": c["text"], "duration": c["duration"]}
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
    save_voice(v)
    return public_voice(v)


def default_settings() -> dict[str, Any]:
    return {"temperature": 0.8, "topP": 0.95, "takes": 3, "verify": True, "normalizeNumbers": True}


# ---------------------------------------------------------------- criação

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
    return round(float(s), 2)


def build_voice(job_id: str, name: str, files: list[str], progress: Progress) -> str:
    voice_id = uuid.uuid4().hex[:16]
    vdir = _voice_dir(voice_id)
    (vdir / "segments").mkdir(parents=True, exist_ok=True)
    (vdir / "candidates").mkdir(exist_ok=True)
    voice: dict[str, Any] = {"id": voice_id, "name": name, "createdAt": int(time.time() * 1000),
                             "status": "building", "jobId": job_id, "settings": default_settings()}
    save_voice(voice)
    try:
        # 1) Decodifica e limpa levemente (remove ronco grave e nivela).
        sources: list[np.ndarray] = []
        for i, f in enumerate(files):
            progress("decode", 2 + 8 * i / max(1, len(files)), f"Lendo gravação {i + 1} de {len(files)}…")
            sources.append(audio.decode(f, WORK_SR, "highpass=f=70,loudnorm=I=-20:TP=-2:LRA=11"))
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
                for seg, text in zip(clips, texts):
                    text = re.sub(r"\s+", " ", text).strip()
                    if len(text) < 3:
                        continue
                    segments.append({"audio": seg, "text": text, "duration": len(seg) / WORK_SR,
                                     "metrics": audio.quality_metrics(seg, WORK_SR)})
            done += len(src) / WORK_SR
        if not segments:
            raise ValueError("Não encontrei fala nas gravações.")

        # 3) Filtra, pontua e salva o conjunto de treino + candidatos a referência.
        progress("select", 72, "Escolhendo os trechos mais limpos…")
        median_db = float(np.median([s["metrics"]["speechDb"] for s in segments]))
        usable = [s for s in segments if s["metrics"]["clip"] < 0.003 and s["metrics"]["snr"] > 18
                  and 2.5 <= s["duration"] <= 20]
        for s in usable:
            s["score"] = _score(s, median_db, for_reference=False)
            s["refScore"] = _score(s, median_db, for_reference=True)
        refs = sorted([s for s in usable if 5 <= s["duration"] <= 12.5], key=lambda s: s["refScore"], reverse=True)[:8]
        if not refs:
            refs = sorted(usable, key=lambda s: s["refScore"], reverse=True)[:5]
        if not refs:
            raise ValueError("As gravações têm muito ruído ou distorção. Grave em ambiente silencioso, sem estourar o volume.")

        candidates = []
        for n, s in enumerate(refs):
            cid = f"c{n + 1}"
            fname = f"candidates/{cid}.wav"
            audio.write_wav(str(vdir / fname), audio.fade(audio.trim_silence(s["audio"], WORK_SR, keep=0.1), WORK_SR, 8), WORK_SR)
            candidates.append({"id": cid, "file": fname, "text": s["text"], "duration": round(s["duration"], 2),
                               "score": s["refScore"]})

        progress("dataset", 82, "Separando o conjunto para treino…")
        lines = []
        for n, s in enumerate(sorted(usable, key=lambda s: s["score"], reverse=True)):
            fname = f"segments/s{n + 1:04d}.wav"
            audio.write_wav(str(vdir / fname), s["audio"], WORK_SR)
            lines.append(json.dumps({"audio": str(vdir / fname), "text": s["text"],
                                     "ref_audio": str(vdir / candidates[0]["file"])}, ensure_ascii=False))
        (vdir / "dataset.jsonl").write_text("\n".join(lines), encoding="utf-8")

        voice.update({
            "status": "ready",
            "candidates": candidates,
            "reference": {"candidateId": candidates[0]["id"], "file": candidates[0]["file"],
                          "text": candidates[0]["text"], "duration": candidates[0]["duration"],
                          "version": int(time.time() * 1000)},
            "stats": {"totalMinutes": round(total_sec / 60, 1), "segments": len(segments),
                      "usableSegments": len(usable),
                      "usableMinutes": round(sum(s["duration"] for s in usable) / 60, 1)},
        })
        save_voice(voice)

        # 4) Prepara o modelo de voz (aquece a GPU) para a primeira frase sair rápido.
        progress("warmup", 92, "Preparando o modelo de voz…")
        ref = voice["reference"]
        TTS.generate("Olá, tudo bem?", str(vdir / ref["file"]), ref["text"], seed=1)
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


def synthesize(voice_id: str, text: str, speed: float = 1.0, pause_ms: int = 0,
               takes: int | None = None) -> tuple[bytes, dict[str, Any]]:
    v = load_voice(voice_id)
    if v.get("status") != "ready":
        raise ValueError("A voz ainda não está pronta.")
    settings = {**default_settings(), **v.get("settings", {})}
    ref = v["reference"]
    vdir = _voice_dir(voice_id)
    ref_path = str(vdir / ref["file"])
    spoken = normalize_pt(text) if settings["normalizeNumbers"] else text.strip()
    n_takes = max(1, min(5, int(takes or settings["takes"])))
    verify = bool(settings["verify"])
    gen = {"temperature": float(settings["temperature"]), "top_p": float(settings["topP"])}

    best: tuple[float, np.ndarray, int, str] | None = None
    base_seed = int.from_bytes(os.urandom(4), "little")
    for i in range(n_takes):
        wav, sr = TTS.generate(spoken, ref_path, ref["text"], seed=base_seed + i, **gen)
        wav = audio.trim_silence(wav, sr, keep=0.06)
        dur = len(wav) / sr
        if not verify:
            best = (1.0, wav, sr, "")
            break
        heard = ASR.transcribe(audio.resample(wav, sr, 16000))
        score = intelligibility(spoken, heard)
        cps = len(spoken) / max(dur, 0.1)
        if cps < 5 or cps > 28:  # balbucio longo ou frase cortada
            score *= 0.5
        if best is None or score > best[0]:
            best = (score, wav, sr, heard)
        if score >= 0.93:
            break
    assert best is not None
    score, wav, sr, heard = best
    free_memory()  # devolve memória da GPU: a placa também desenha a tela
    wav = audio.normalize(wav, sr, target_db=-19.0)
    wav = audio.atempo(wav, sr, speed)
    wav = audio.fade(wav, sr, 6)
    if pause_ms > 0:
        wav = np.concatenate([wav, np.zeros(int(sr * pause_ms / 1000), dtype=np.float32)])
    return audio.wav_bytes(wav, sr), {"score": round(score, 3), "heard": heard, "takes": i + 1,
                                      "sampleRate": sr, "spokenText": spoken}
