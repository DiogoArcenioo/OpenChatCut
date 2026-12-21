"""Aplica e remove o treino fino de uma voz sobre o modelo base já carregado."""
from __future__ import annotations

from pathlib import Path
from typing import Any

import torch
from safetensors import safe_open

TALKER_TARGETS = ("q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj")
PREDICTOR_TARGETS = TALKER_TARGETS


@torch.no_grad()
def apply(model: Any, base_dir: str, adapter: str | None, touched: set[str]) -> set[str]:
    """Deixa o modelo = base + adapter e devolve quais camadas mudaram (para desfazer depois).

    Copia por cima dos mesmos pesos, então os grafos CUDA continuam valendo. Os pesos originais
    voltam sempre do arquivo do modelo, sem acumular erro de arredondamento.
    """
    delta = safe_open(adapter, "pt", device="cuda:0") if adapter else None
    changed = {k[:-2] for k in delta.keys() if k.endswith(".a")} if delta else set()
    left = {f"{n}.weight" for n in touched | changed}
    for file in sorted(Path(base_dir).glob("*.safetensors")):
        with safe_open(str(file), "pt", device="cuda:0") as base:
            for key in left & set(base.keys()):
                name = key.removesuffix(".weight")
                weight = base.get_tensor(key).float()
                if name in changed:
                    weight += delta.get_tensor(f"{name}.b").float() @ delta.get_tensor(f"{name}.a").float()
                param = model.get_submodule(name).weight
                param.copy_(weight.to(param.dtype))
                left.discard(key)
    if left:
        raise RuntimeError(f"Treino incompatível com o modelo: {sorted(left)[:2]}")
    return changed
