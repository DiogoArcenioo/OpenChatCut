"""Baixa os modelos do clonador de voz (uma vez, ~6 GB) para voice-service/models."""
import os
from pathlib import Path

os.environ.setdefault("HF_HOME", str(Path(__file__).resolve().parent / "models"))
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

from huggingface_hub import snapshot_download  # noqa: E402

MODELS = [
    (os.environ.get("OCC_TTS_MODEL", "Qwen/Qwen3-TTS-12Hz-1.7B-Base"), None),
    (os.environ.get("OCC_ASR_MODEL", "openai/whisper-large-v3-turbo"), ["*.json", "*.safetensors", "*.txt", "*.model"]),
]

for repo, patterns in MODELS:
    print(f"[voz] Baixando {repo}…", flush=True)
    print("      ", snapshot_download(repo, allow_patterns=patterns), flush=True)
print("[voz] Modelos prontos. Inicie com: npm run voice:start")
