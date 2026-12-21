"""Motores de IA: Whisper (transcrição/checagem) e Qwen3-TTS (clonagem)."""
from __future__ import annotations

import gc
import os
import threading
from typing import Any

import numpy as np
import torch

TTS_MODEL = os.environ.get("OCC_TTS_MODEL", "Qwen/Qwen3-TTS-12Hz-1.7B-Base")
ASR_MODEL = os.environ.get("OCC_ASR_MODEL", "openai/whisper-large-v3-turbo")

# Uma única GPU: todas as operações de modelo passam por esta trava.
GPU_LOCK = threading.RLock()


def device() -> str:
    return "cuda:0" if torch.cuda.is_available() else "cpu"


def dtype() -> torch.dtype:
    if not torch.cuda.is_available():
        return torch.float32
    major, _ = torch.cuda.get_device_capability(0)
    # Turing (RTX 20xx) só emula bf16; fp16 é nativo e bem mais rápido.
    return torch.bfloat16 if major >= 8 else torch.float16


def gpu_info() -> dict[str, Any]:
    if not torch.cuda.is_available():
        return {"name": "CPU", "vramGb": 0}
    props = torch.cuda.get_device_properties(0)
    return {"name": props.name, "vramGb": round(props.total_memory / 1024 ** 3, 1)}


def local_model(repo: str) -> str:
    """Usa a cópia já baixada (funciona offline); baixa só se ainda não existir."""
    if os.path.isdir(repo):
        return repo
    from huggingface_hub import snapshot_download
    try:
        return snapshot_download(repo, local_files_only=True)
    except Exception:  # noqa: BLE001 - primeira execução: baixa o modelo
        return snapshot_download(repo)


def free_memory() -> None:
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()


class Asr:
    def __init__(self) -> None:
        self.pipe = None

    @property
    def loaded(self) -> bool:
        return self.pipe is not None

    def load(self) -> None:
        if self.pipe is not None:
            return
        from transformers import pipeline
        self.pipe = pipeline(
            "automatic-speech-recognition", model=local_model(ASR_MODEL),
            dtype=dtype(), device=device(),
        )

    def unload(self) -> None:
        self.pipe = None
        free_memory()

    def transcribe_batch(self, clips16k: list[np.ndarray], batch_size: int = 8) -> list[str]:
        """Transcreve vários trechos curtos (até 30 s cada) de uma vez."""
        if not clips16k:
            return []
        self.load()
        with GPU_LOCK, torch.inference_mode():
            results = self.pipe(
                [{"raw": c, "sampling_rate": 16000} for c in clips16k], batch_size=batch_size,
                generate_kwargs={"language": "portuguese", "task": "transcribe"},
            )
        return [(r.get("text") or "").strip() for r in results]

    def transcribe(self, audio16k: np.ndarray) -> str:
        self.load()
        with GPU_LOCK, torch.inference_mode():
            result = self.pipe(
                {"raw": audio16k, "sampling_rate": 16000},
                generate_kwargs={"language": "portuguese", "task": "transcribe"},
            )
        return (result.get("text") or "").strip()


class Tts:
    """Qwen3-TTS acelerado com CUDA Graphs (faster-qwen3-tts)."""

    def __init__(self) -> None:
        self.fast = None
        self._language: str | None = None
        self._adapter: tuple[str, int] | None = None  # treino fino aplicado agora
        self._touched: set[str] = set()

    @property
    def loaded(self) -> bool:
        return self.fast is not None

    def load(self) -> None:
        if self.fast is not None:
            return
        from faster_qwen3_tts import FasterQwen3TTS
        with GPU_LOCK:
            self.fast = FasterQwen3TTS.from_pretrained(
                local_model(TTS_MODEL), device="cuda" if torch.cuda.is_available() else "cpu",
                dtype=dtype(), attn_implementation="sdpa", max_seq_len=int(os.environ.get("OCC_TTS_MAX_SEQ", "1024")), local_files_only=True,
            )

    def unload(self) -> None:
        self.fast = None
        self._adapter, self._touched = None, set()
        free_memory()

    def language(self) -> str:
        """Nome exato que o modelo usa para português."""
        if self._language:
            return self._language
        self.load()
        langs: list[str] = []
        try:
            langs = list(self.fast.model.get_supported_languages() or [])
        except Exception:  # noqa: BLE001 - API opcional
            langs = []
        match = next((l for l in langs if "portug" in str(l).lower()), None)
        self._language = str(match) if match else "Portuguese"
        return self._language

    def forget(self, ref_path: str) -> None:
        if self.fast is not None:
            cache = self.fast._voice_prompt_cache  # noqa: SLF001 - cache da referência
            for key in [k for k in cache if str(k[0]).startswith(ref_path)]:
                del cache[key]

    def use_adapter(self, path: str | None) -> None:
        """Troca o treino fino carregado; None volta ao modelo original."""
        wanted = (path, os.stat(path).st_mtime_ns) if path else None
        if wanted == self._adapter:
            return
        from . import adapters
        self.load()
        with GPU_LOCK:
            try:
                self._touched = adapters.apply(self.fast.model.model, local_model(TTS_MODEL), path, self._touched)
            except Exception:
                self.unload()  # pesos pela metade: recarrega limpo na próxima
                raise
            self._adapter = wanted

    def speaker_embedding(self, wav: np.ndarray, sr: int) -> np.ndarray:
        """Impressão digital da voz (x-vector do próprio Qwen3-TTS), normalizada."""
        self.load()
        if sr != 24000:
            from .audio import resample
            wav = resample(wav, sr, 24000)
        core = self.fast.model.model  # Qwen3TTSForConditionalGeneration
        with GPU_LOCK, torch.inference_mode():
            emb = core.extract_speaker_embedding(audio=np.ascontiguousarray(wav, dtype=np.float32), sr=24000)
        v = emb.float().reshape(-1).cpu().numpy()
        return v / (np.linalg.norm(v) + 1e-9)

    def generate(self, text: str, ref_path: str, ref_text: str, seed: int,
                 temperature: float = 0.8, top_p: float = 0.95,
                 adapter: str | None = None) -> tuple[np.ndarray, int]:
        self.load()
        max_tokens = int(min(700, max(160, len(text) * 2 + 120)))
        with GPU_LOCK, torch.inference_mode():
            self.use_adapter(adapter)  # dentro da trava: outra voz não troca no meio
            torch.manual_seed(seed)
            if torch.cuda.is_available():
                torch.cuda.manual_seed_all(seed)
            wavs, sr = self.fast.generate_voice_clone(
                text=text, language=self.language(), ref_audio=ref_path, ref_text=ref_text,
                max_new_tokens=max_tokens, temperature=temperature, top_p=top_p,
            )
        return np.asarray(wavs[0], dtype=np.float32).reshape(-1), int(sr)


ASR = Asr()
TTS = Tts()
