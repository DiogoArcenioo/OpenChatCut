"""Treino fino (LoRA) do Qwen3-TTS com todas as gravações de uma voz.

A clonagem comum só ouve ~22 s de exemplo. Aqui o modelo estuda todos os trechos limpos
e guarda o que aprendeu num arquivo pequeno (adapter.safetensors) na pasta da voz.
O modelo original nunca é alterado: ver adapters.py.

Medido em 20/12/2026 com 23 min de conversa: depois da 2ª época o modelo decora (erro de
validação sobe) e a dicção piora. Por isso paramos cedo e aplicamos só parte do ajuste.
"""
from __future__ import annotations

import json
import math
import random
import time
from pathlib import Path
from typing import Any, Callable

import numpy as np
import soundfile as sf
import torch
from torch import nn

from .adapters import PREDICTOR_TARGETS, TALKER_TARGETS
from .engines import TTS_MODEL, free_memory, local_model
from .textnorm import normalize_pt

FPS = 12.5
SUB_LOSS = 0.3  # peso dos 15 níveis finos de som, como no treino oficial


class LoraLinear(nn.Module):
    def __init__(self, base: nn.Linear, rank: int, alpha: float) -> None:
        super().__init__()
        self.base = base
        self.scale = alpha / rank
        dev = base.weight.device
        self.a = nn.Parameter(torch.empty(rank, base.in_features, device=dev, dtype=torch.float32))
        self.b = nn.Parameter(torch.zeros(base.out_features, rank, device=dev, dtype=torch.float32))
        nn.init.kaiming_uniform_(self.a, a=math.sqrt(5))

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.base(x) + nn.functional.linear(nn.functional.linear(x, self.a), self.b) * self.scale


def _inject(root: nn.Module, prefix: str, targets: tuple[str, ...], rank: int, alpha: float) -> dict[str, LoraLinear]:
    found = [(n, m) for n, m in root.named_modules() if isinstance(m, nn.Linear) and n.split(".")[-1] in targets]
    out = {}
    for name, mod in found:
        parent = root.get_submodule(name.rpartition(".")[0])
        lora = LoraLinear(mod, rank, alpha)
        setattr(parent, name.rpartition(".")[2], lora)
        out[f"{prefix}.{name}"] = lora
    return out


class Sequencer:
    """Monta a mesma entrada que a geração usa, com a fala verdadeira como resposta."""

    def __init__(self, qwen: Any, language: str) -> None:
        self.q, self.m = qwen, qwen.model
        self.t = self.m.talker
        self.c = self.m.config.talker_config
        self.lang = self.c.codec_language_id[language.lower()]

    def _ids(self, ids: list[int]) -> torch.Tensor:
        return torch.tensor([ids], device=self.t.device)

    def _codec(self, ids: list[int]) -> torch.Tensor:
        return self.t.get_input_embeddings()(self._ids(ids))

    def _text(self, ids: torch.Tensor) -> torch.Tensor:
        return self.t.text_projection(self.t.get_text_embeddings()(ids))

    @torch.no_grad()
    def build(self, text: str, codes: torch.Tensor, spk: torch.Tensor, ref_text: str = "") -> tuple[torch.Tensor, int] | None:
        c, cfg = self.c, self.m.config
        ids = self.q._tokenize_texts([self.q._build_assistant_text(text)])[0].to(self.t.device)  # noqa: SLF001
        bos, eos, pad = self._text(self._ids([cfg.tts_bos_token_id, cfg.tts_eos_token_id, cfg.tts_pad_token_id])).chunk(3, dim=1)
        head = torch.cat([self._codec([c.codec_think_id, c.codec_think_bos_id, self.lang, c.codec_think_eos_id]),
                          spk.to(self.t.device, self.t.dtype).view(1, 1, -1), self._codec([c.codec_pad_id])], dim=1)
        head = head + torch.cat([pad.expand(-1, head.shape[1] - 1, -1), bos], dim=1)
        spoken = ids[:, 3:-5]
        if ref_text:  # separado em pedaços próprios, como na geração
            ref = self.q._tokenize_texts([self.q._build_ref_text(ref_text)])[0].to(self.t.device)  # noqa: SLF001
            spoken = torch.cat([ref[:, 3:-2], spoken], dim=1)
        words = torch.cat([self._text(spoken), eos], dim=1)
        frames = sum(self.t.get_input_embeddings()(codes[:, :1]) if i == 0
                     else self.t.code_predictor.get_input_embeddings()[i - 1](codes[:, i:i + 1])
                     for i in range(c.num_code_groups)).squeeze(1).unsqueeze(0)
        sound = torch.cat([self._codec([c.codec_bos_id]), frames], dim=1)
        if words.shape[1] > sound.shape[1]:
            return None
        words = torch.cat([words, pad.expand(-1, sound.shape[1] - words.shape[1], -1)], dim=1)
        start = 3 + head.shape[1]
        return torch.cat([self._text(ids[:, :3]), head, words + sound], dim=1), start

    def loss(self, text: str, codes: torch.Tensor, spk: torch.Tensor, ref_text: str = "") -> tuple[torch.Tensor, torch.Tensor] | None:
        built = self.build(text, codes, spk, ref_text)
        if built is None:
            return None
        embeds, start = built
        hidden = self.t.model(inputs_embeds=embeds, use_cache=False).last_hidden_state[0, start:]
        logits = self.t.codec_head(hidden).float()
        target = torch.cat([codes[:, 0], codes.new_tensor([self.c.codec_eos_token_id])])
        main = nn.functional.cross_entropy(logits, target)
        frames = hidden[:-1]
        if frames.shape[0] > 160 and torch.is_grad_enabled():  # sorteia quadros: cabe na placa de 8 GB
            pick = torch.randperm(frames.shape[0], device=frames.device)[:160]
            frames, sub_codes = frames[pick], codes[pick]
        else:
            sub_codes = codes
        sub_logits, _ = self.t.forward_sub_talker_finetune(sub_codes, frames)
        sub = nn.functional.cross_entropy(sub_logits.float().flatten(0, 1), sub_codes[:, 1:].flatten())
        return main, sub


def train(items: list[dict[str, Any]], out_dir: Path, *, epochs: int = 6, rank: int = 32, lr: float = 1e-4,
          accum: int = 4, val_count: int = 24, seed: int = 7,
          report: Callable[[float, str], None] = lambda p, m: None) -> dict[str, Any]:
    """items: [{audio: caminho wav 24 kHz, text, source, repeat}]. Salva um adapter por época em out_dir.

    repeat > 1 faz o modelo estudar mais aquele trecho (ex.: narração, no meio de conversa).
    """
    from qwen_tts import Qwen3TTSModel

    out_dir.mkdir(parents=True, exist_ok=True)
    rng = random.Random(seed)
    torch.manual_seed(seed)
    # fp16 nativo na RTX 20xx; os ajustes (LoRA) ficam em fp32.
    qwen = Qwen3TTSModel.from_pretrained(local_model(TTS_MODEL), device_map="cuda:0", dtype=torch.float16,
                                         attn_implementation="sdpa")
    m = qwen.model
    report(1, "Convertendo as gravações…")
    sil = np.zeros(int(24000 * 0.5), np.float32)
    data = []
    for it in items:
        wav, _ = sf.read(it["audio"], dtype="float32")
        with torch.inference_mode():
            codes = m.speech_tokenizer.encode([wav], sr=24000).audio_codes[0]
            padded = m.speech_tokenizer.encode([np.concatenate([wav, sil])], sr=24000).audio_codes[0]
            spk = m.extract_speaker_embedding(audio=wav, sr=24000)
        data.append({"text": normalize_pt(it["text"]), "codes": codes.long().cpu().clone(),
                     "refcodes": padded.long().cpu().clone(), "spk": spk.float().cpu().clone(),
                     "source": it.get("source", 0), "repeat": int(it.get("repeat", 1))})
    m.speech_tokenizer = None
    m.speaker_encoder = None
    free_memory()

    order = list(range(len(data)))
    rng.shuffle(order)
    held = [i for i in order if data[i]["repeat"] == 1][:val_count]  # trecho precioso não vai para a prova
    val = [data[i] for i in held]
    tr = [data[i] for i in order if i not in set(held) for _ in range(data[i]["repeat"])]
    mean_spk = torch.stack([d["spk"] for d in tr]).mean(0)
    for p in m.parameters():
        p.requires_grad_(False)
    loras = {**_inject(m.talker.model, "talker.model", TALKER_TARGETS, rank, rank),
             **_inject(m.talker.code_predictor, "talker.code_predictor", PREDICTOR_TARGETS, rank // 2, rank // 2)}
    m.talker.model.gradient_checkpointing_enable({"use_reentrant": False})
    m.talker.code_predictor.model.gradient_checkpointing_enable({"use_reentrant": False})
    m.talker.train()
    params = [p for x in loras.values() for p in (x.a, x.b)]
    opt = torch.optim.AdamW(params, lr=lr, weight_decay=0.01)
    steps = math.ceil(len(tr) / accum) * epochs
    sched = torch.optim.lr_scheduler.LambdaLR(
        opt, lambda s: min(1.0, (s + 1) / 20) * (0.1 + 0.9 * 0.5 * (1 + math.cos(math.pi * min(1.0, s / steps)))))
    scaler = torch.amp.GradScaler("cuda", init_scale=1024)
    seq = Sequencer(qwen, "Portuguese")

    def example(d: dict[str, Any], pool: list[dict[str, Any]], r: random.Random) -> tuple[str, torch.Tensor, torch.Tensor, str]:
        """Metade com uma fala de exemplo antes (é assim que a narração é gerada)."""
        codes, ref_text = d["codes"], ""
        spk = mean_spk if r.random() < 0.6 else r.choice(pool)["spk"]
        if r.random() < 0.6:
            ref = r.choice([p for p in pool if p is not d and p["source"] == d["source"]] or pool)
            if len(ref["codes"]) + len(codes) < 340:
                ref_text, codes = ref["text"], torch.cat([ref["refcodes"], codes])
        return d["text"], codes.cuda(), spk, ref_text

    def evaluate() -> float:
        r, total = random.Random(1), []
        with torch.no_grad(), torch.autocast("cuda", torch.float16):
            for d in val:
                got = seq.loss(*example(d, val, r))
                if got:
                    total.append(float(got[0] + SUB_LOSS * got[1]))
        return float(np.mean(total))

    from safetensors.torch import save_file
    history = [{"epoch": 0, "val": round(evaluate(), 4)}]
    print(history[-1], "vram", round(torch.cuda.max_memory_allocated() / 2**30, 2), flush=True)
    t0, done = time.time(), 0
    for ep in range(1, epochs + 1):
        rng.shuffle(tr)
        run = []
        for k, d in enumerate(tr):
            with torch.autocast("cuda", torch.float16):
                got = seq.loss(*example(d, tr, rng))
            if got:
                loss = got[0] + SUB_LOSS * got[1]
                if torch.isfinite(loss):
                    run.append(float(loss.detach()))
                    scaler.scale(loss / accum).backward()
            if (k + 1) % accum == 0 or k + 1 == len(tr):
                scaler.unscale_(opt)
                nn.utils.clip_grad_norm_(params, 1.0)
                scaler.step(opt)
                scaler.update()
                opt.zero_grad(set_to_none=True)
                sched.step()
            done += 1
            if done % 25 == 0:
                left = (time.time() - t0) / done * (len(tr) * epochs - done)
                report(2 + 96 * done / (len(tr) * epochs), f"Treinando ({ep} de {epochs}), faltam {left / 60:.0f} min")
                print(f"{done} perda {np.mean(run[-25:]):.3f} faltam {left / 60:.1f} min "
                      f"vram {torch.cuda.max_memory_allocated() / 2**30:.2f}", flush=True)
        history.append({"epoch": ep, "train": round(float(np.mean(run)), 4), "val": round(evaluate(), 4)})
        print(history[-1], flush=True)
        tensors = {}
        for name, x in loras.items():
            tensors[f"{name}.a"] = x.a.detach().half().cpu().contiguous()
            tensors[f"{name}.b"] = (x.b.detach() * x.scale).half().cpu().contiguous()
        tensors["speaker"] = mean_spk.clone()
        save_file(tensors, str(out_dir / f"epoch{ep}.safetensors"))
        (out_dir / "history.json").write_text(json.dumps(history, indent=1), encoding="utf-8")
        best = min(history[1:], key=lambda h: h["val"])
        if ep - best["epoch"] >= 2:
            break
    best = min(history[1:], key=lambda h: h["val"])
    return {"history": history, "train": len(tr), "val": len(val), "best": str(out_dir / f"epoch{best['epoch']}.safetensors")}


def install(source: str, target: Path, strength: float) -> None:
    """Grava o treino na voz com a dose escolhida (1 = inteiro)."""
    from safetensors.torch import load_file, save_file
    tensors = load_file(source)
    tmp = target.with_suffix(".tmp")
    save_file({k: (t * strength if k.endswith(".b") else t).contiguous() for k, t in tensors.items()}, str(tmp))
    tmp.replace(target)
