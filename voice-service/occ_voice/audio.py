"""Decodificação, análise e acabamento de áudio (ffmpeg + numpy)."""
from __future__ import annotations

import io
import os
import shutil
import subprocess

import numpy as np
import soundfile as sf


def ffmpeg_bin() -> str:
    return os.environ.get("OCC_FFMPEG") or shutil.which("ffmpeg") or "ffmpeg"


def _run(cmd: list[str], data: bytes | None = None) -> bytes:
    proc = subprocess.run(cmd, input=data, capture_output=True)
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr.decode("utf-8", "replace")[-400:] or "ffmpeg falhou")
    return proc.stdout


def decode(path: str, sr: int, filters: str | None = None) -> np.ndarray:
    """Qualquer arquivo de áudio/vídeo -> float32 mono na taxa pedida."""
    cmd = [ffmpeg_bin(), "-v", "error", "-nostdin", "-i", path, "-vn", "-ac", "1", "-ar", str(sr)]
    if filters:
        cmd += ["-af", filters]
    cmd += ["-f", "f32le", "-"]
    return np.frombuffer(_run(cmd), dtype=np.float32).copy()


def resample(x: np.ndarray, sr_in: int, sr_out: int) -> np.ndarray:
    if sr_in == sr_out:
        return x
    cmd = [ffmpeg_bin(), "-v", "error", "-nostdin", "-f", "f32le", "-ar", str(sr_in), "-ac", "1", "-i", "-",
           "-af", "aresample=resampler=soxr", "-ar", str(sr_out), "-f", "f32le", "-"]
    return np.frombuffer(_run(cmd, x.astype(np.float32).tobytes()), dtype=np.float32).copy()


def atempo(x: np.ndarray, sr: int, speed: float) -> np.ndarray:
    """Muda a velocidade sem alterar o tom."""
    if abs(speed - 1.0) < 0.01:
        return x
    cmd = [ffmpeg_bin(), "-v", "error", "-nostdin", "-f", "f32le", "-ar", str(sr), "-ac", "1", "-i", "-",
           "-af", f"atempo={speed:.3f}", "-f", "f32le", "-"]
    return np.frombuffer(_run(cmd, x.astype(np.float32).tobytes()), dtype=np.float32).copy()


def frame_db(x: np.ndarray, sr: int, win: float = 0.02) -> np.ndarray:
    n = max(1, int(sr * win))
    frames = len(x) // n
    if frames == 0:
        return np.array([-120.0])
    rms = np.sqrt(np.mean(x[: frames * n].reshape(frames, n) ** 2, axis=1) + 1e-12)
    return 20 * np.log10(rms + 1e-12)


def trim_silence(x: np.ndarray, sr: int, thresh_db: float = -45.0, keep: float = 0.08,
                 rel_db: float | None = None) -> np.ndarray:
    """Corta silêncio nas pontas. Com rel_db, o limiar acompanha o volume da fala
    (fala - rel_db), para cortar também respiração e ruído baixo do fim do take."""
    db = frame_db(x, sr)
    if rel_db is not None and np.any(db > -60):
        thresh_db = max(thresh_db, float(np.percentile(db[db > -60], 90)) - rel_db)
    voiced = np.where(db > thresh_db)[0]
    if len(voiced) == 0:
        return x
    n = int(sr * 0.02)
    start = max(0, voiced[0] * n - int(sr * keep))
    end = min(len(x), (voiced[-1] + 1) * n + int(sr * keep))
    return x[start:end]


def normalize(x: np.ndarray, sr: int, target_db: float = -20.0, peak_db: float = -1.0) -> np.ndarray:
    """Nivela o volume da fala (RMS dos trechos com voz) com teto de pico."""
    db = frame_db(x, sr)
    speech = db[db > -45]
    if len(speech) == 0:
        return x
    level = 10 * np.log10(np.mean(10 ** (speech / 10)))
    gain = 10 ** ((target_db - level) / 20)
    y = x * gain
    peak = np.max(np.abs(y)) + 1e-9
    limit = 10 ** (peak_db / 20)
    if peak > limit:
        y = y * (limit / peak)
    return y.astype(np.float32)


def fade(x: np.ndarray, sr: int, ms: float = 12.0) -> np.ndarray:
    n = min(len(x) // 2, int(sr * ms / 1000))
    if n <= 0:
        return x
    y = x.copy()
    ramp = np.linspace(0.0, 1.0, n, dtype=np.float32)
    y[:n] *= ramp
    y[-n:] *= ramp[::-1]
    return y


def quality_metrics(x: np.ndarray, sr: int) -> dict[str, float]:
    """Indicadores para escolher bons trechos de referência."""
    db = frame_db(x, sr)
    speech_db = float(np.percentile(db, 90))
    noise_db = float(np.percentile(db, 10))
    clip = float(np.mean(np.abs(x) > 0.985))
    silent = db < (speech_db - 30)
    longest = run = 0
    for s in silent:
        run = run + 1 if s else 0
        longest = max(longest, run)
    return {
        "snr": speech_db - noise_db,
        "speechDb": speech_db,
        "clip": clip,
        "maxSilence": longest * 0.02,
    }


def wav_bytes(x: np.ndarray, sr: int) -> bytes:
    buf = io.BytesIO()
    sf.write(buf, np.clip(x, -1, 1), sr, format="WAV", subtype="PCM_16")
    return buf.getvalue()


def write_wav(path: str, x: np.ndarray, sr: int) -> None:
    sf.write(path, np.clip(x, -1, 1), sr, subtype="PCM_16")


def speech_segments(x: np.ndarray, sr: int, min_len: float = 2.5, max_len: float = 14.0) -> list[tuple[int, int]]:
    """Divide fala longa em trechos cortados nas pausas naturais (nunca no meio de palavra)."""
    hop = 0.02
    db = frame_db(x, sr, hop)
    if len(db) < 10:
        return []
    noise = float(np.percentile(db, 10))
    speech = float(np.percentile(db, 95))
    thresh = max(noise + 10.0, speech - 38.0)
    voiced = db > thresh
    # Preenche micro-pausas (< 150 ms) dentro das palavras.
    fill = int(0.15 / hop)
    idx = np.where(voiced)[0]
    for a, b in zip(idx[:-1], idx[1:]):
        if 1 < b - a <= fill:
            voiced[a:b] = True
    regions: list[list[int]] = []
    i = 0
    n = len(voiced)
    while i < n:
        if voiced[i]:
            j = i
            while j < n and voiced[j]:
                j += 1
            if (j - i) * hop >= 0.12:
                regions.append([i, j])
            i = j
        else:
            i += 1
    if not regions:
        return []
    groups: list[list[int]] = [regions[0][:]]
    for start, end in regions[1:]:
        cur = groups[-1]
        gap = (start - cur[1]) * hop
        cur_len = (cur[1] - cur[0]) * hop
        new_len = (end - cur[0]) * hop
        if new_len <= max_len and (gap < 0.35 or (gap < 0.9 and cur_len < min_len + 1.0)):
            cur[1] = end
        else:
            groups.append([start, end])
    out: list[tuple[int, int]] = []
    for k, (start, end) in enumerate(groups):
        prev_end = groups[k - 1][1] if k else 0
        next_start = groups[k + 1][0] if k + 1 < len(groups) else n
        pad_a = min(0.15 / hop, (start - prev_end) / 2)
        pad_b = min(0.22 / hop, (next_start - end) / 2)
        a = int(max(0, start - pad_a) * hop * sr)
        b = int(min(n, end + pad_b) * hop * sr)
        if (b - a) / sr >= 1.2:
            out.append((a, min(len(x), b)))
    return out
