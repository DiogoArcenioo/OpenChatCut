"""Treina uma voz já clonada com todas as gravações dela.

Uso (feche a narração no site antes; a placa de vídeo fica ocupada):
  voice-service/.venv/Scripts/python voice-service/train_voice.py <id da voz>
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
os.environ.setdefault("HF_HOME", str(HERE / "models"))
os.environ.setdefault("HF_HUB_OFFLINE", "1")
sys.path.insert(0, str(HERE))

from occ_voice import finetune, voices  # noqa: E402


def install(voice_id: str, source: str, strength: float) -> None:
    finetune.install(source, voices._voice_dir(voice_id) / "adapter.safetensors", strength)  # noqa: SLF001
    voice = voices.load_voice(voice_id)
    voice["adapter"] = "adapter.safetensors"
    voices.save_voice(voice)
    print("Treino instalado na voz", voice["name"])


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("voice")
    p.add_argument("--epochs", type=int, default=6)
    p.add_argument("--lr", type=float, default=1e-4)
    p.add_argument("--limit", type=int, default=0, help="usa só os primeiros trechos (teste rápido)")
    p.add_argument("--out", default="")
    p.add_argument("--strength", type=float, default=0.6, help="dose do treino: mais = timbre, menos = dicção")
    p.add_argument("--install", default="", help="instala este arquivo já treinado, sem treinar de novo")
    a = p.parse_args()
    vdir = voices._voice_dir(a.voice)  # noqa: SLF001
    if a.install:
        install(a.voice, a.install, a.strength)
        return
    items = [json.loads(line) for line in (vdir / "dataset.jsonl").read_text(encoding="utf-8").splitlines()]
    if a.limit:
        items = items[: a.limit]
    info = finetune.train(items, Path(a.out) if a.out else vdir / "training", epochs=a.epochs, lr=a.lr,
                          val_count=min(24, max(2, len(items) // 10)))
    print(json.dumps(info))
    if not a.out:
        install(a.voice, info["best"], a.strength)


if __name__ == "__main__":
    main()
