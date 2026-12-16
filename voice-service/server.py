"""Clonador de voz local do OpenChatCut.

Uso:  uv run --project voice-service python voice-service/server.py
Escuta apenas em 127.0.0.1:8765. O OpenChatCut conversa com ele pelo servidor Node.
"""
from __future__ import annotations

import os
import sys
import threading
import time
import traceback
import uuid
from pathlib import Path
from typing import Any

os.environ.setdefault("HF_HOME", str(Path(__file__).resolve().parent / "models"))
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

import uvicorn  # noqa: E402
from fastapi import FastAPI, HTTPException, Request  # noqa: E402
from fastapi.responses import FileResponse, JSONResponse, Response  # noqa: E402
from pydantic import BaseModel, Field  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
from occ_voice import voices  # noqa: E402
from occ_voice.engines import ASR, ASR_MODEL, TTS, TTS_MODEL, gpu_info  # noqa: E402

HOST = "127.0.0.1"
PORT = int(os.environ.get("OCC_VOICE_PORT", "8765"))
CLIENT_HEADER = "x-occ-client"
AUDIO_EXT = {".wav", ".mp3", ".m4a", ".aac", ".flac", ".ogg", ".opus", ".webm", ".mp4", ".mov", ".mkv"}

app = FastAPI(title="OpenChatCut Voice", docs_url=None, redoc_url=None, openapi_url=None)
JOBS: dict[str, dict[str, Any]] = {}
JOBS_LOCK = threading.Lock()


@app.middleware("http")
async def guard(request: Request, call_next):
    # Só o servidor do OpenChatCut (mesma máquina) usa este serviço.
    if request.method != "GET" and request.headers.get(CLIENT_HEADER) != "openchatcut":
        return JSONResponse({"error": "Cliente não autorizado."}, status_code=403)
    return await call_next(request)


def _err(exc: Exception) -> HTTPException:
    if isinstance(exc, KeyError):
        return HTTPException(404, str(exc.args[0]) if exc.args else "Não encontrado.")
    if isinstance(exc, ValueError):
        return HTTPException(400, str(exc))
    traceback.print_exc()
    return HTTPException(500, "Falha interna no clonador de voz.")


@app.exception_handler(HTTPException)
async def http_error(_: Request, exc: HTTPException):
    return JSONResponse({"error": exc.detail}, status_code=exc.status_code)


@app.get("/health")
def health() -> dict[str, Any]:
    busy = any(j["status"] in ("queued", "running") for j in JOBS.values())
    return {"ok": True, "engine": "qwen3-tts", "ttsModel": TTS_MODEL, "asrModel": ASR_MODEL,
            "gpu": gpu_info(), "loaded": {"tts": TTS.loaded, "asr": ASR.loaded}, "busy": busy}


@app.get("/voices")
def get_voices() -> dict[str, Any]:
    return {"voices": voices.list_voices()}


class CreateVoice(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    files: list[str] = Field(min_length=1, max_length=40)


@app.post("/voices")
def create_voice(body: CreateVoice) -> dict[str, Any]:
    files = []
    for f in body.files:
        p = Path(f)
        if not p.is_file() or p.suffix.lower() not in AUDIO_EXT:
            raise HTTPException(400, f"Arquivo de áudio inválido: {p.name}")
        files.append(str(p))
    job_id = uuid.uuid4().hex[:12]
    job: dict[str, Any] = {"id": job_id, "status": "queued", "stage": "queued", "progress": 0.0,
                           "message": "Na fila…", "voiceId": None, "error": None, "startedAt": time.time()}
    with JOBS_LOCK:
        JOBS[job_id] = job

    def progress(stage: str, pct: float, message: str) -> None:
        job.update(stage=stage, progress=round(pct, 1), message=message)

    def worker() -> None:
        job["status"] = "running"
        try:
            job["voiceId"] = voices.build_voice(job_id, body.name.strip(), files, progress)
            job["status"] = "done"
        except Exception as exc:  # noqa: BLE001
            traceback.print_exc()
            job.update(status="error", error=str(exc) if isinstance(exc, ValueError) else
                       f"Falha ao criar a voz: {exc}")

    threading.Thread(target=worker, daemon=True).start()
    return {"jobId": job_id}


@app.get("/jobs/{job_id}")
def get_job(job_id: str) -> dict[str, Any]:
    job = JOBS.get(job_id)
    if not job:
        raise HTTPException(404, "Tarefa não encontrada.")
    return job


@app.get("/voices/{voice_id}")
def get_voice(voice_id: str) -> dict[str, Any]:
    try:
        return voices.public_voice(voices.load_voice(voice_id))
    except Exception as exc:  # noqa: BLE001
        raise _err(exc) from exc


@app.delete("/voices/{voice_id}")
def remove_voice(voice_id: str) -> dict[str, Any]:
    try:
        voices.delete_voice(voice_id)
        return {"ok": True}
    except Exception as exc:  # noqa: BLE001
        raise _err(exc) from exc


@app.get("/voices/{voice_id}/candidates/{candidate_id}/audio")
def candidate_audio(voice_id: str, candidate_id: str):
    try:
        return FileResponse(voices.candidate_path(voice_id, candidate_id), media_type="audio/wav")
    except Exception as exc:  # noqa: BLE001
        raise _err(exc) from exc


class Reference(BaseModel):
    candidateId: str = Field(min_length=1, max_length=20)
    text: str | None = Field(default=None, max_length=600)


@app.put("/voices/{voice_id}/reference")
def put_reference(voice_id: str, body: Reference) -> dict[str, Any]:
    try:
        return voices.set_reference(voice_id, body.candidateId, body.text)
    except Exception as exc:  # noqa: BLE001
        raise _err(exc) from exc


@app.put("/voices/{voice_id}/settings")
def put_settings(voice_id: str, body: dict[str, Any]) -> dict[str, Any]:
    try:
        return voices.update_settings(voice_id, body)
    except Exception as exc:  # noqa: BLE001
        raise _err(exc) from exc


class Synthesize(BaseModel):
    text: str = Field(min_length=1, max_length=12000)
    voiceId: str = Field(min_length=1, max_length=100)
    speed: float = Field(default=1.0, ge=0.7, le=1.3)
    pauseMs: int = Field(default=0, ge=0, le=2000)
    takes: int | None = Field(default=None, ge=1, le=5)
    language: str | None = None


@app.post("/synthesize")
def synthesize(body: Synthesize):
    try:
        wav, info = voices.synthesize(body.voiceId, body.text, body.speed, body.pauseMs, body.takes)
    except Exception as exc:  # noqa: BLE001
        raise _err(exc) from exc
    headers = {"X-Quality-Score": str(info["score"]), "X-Takes": str(info["takes"]),
               "X-Voice-Similarity": str(info["similarity"])}
    return Response(content=wav, media_type="audio/wav", headers=headers)


if __name__ == "__main__":
    print(f"[voz] Clonador local em http://{HOST}:{PORT}  (GPU: {gpu_info()['name']})", flush=True)
    uvicorn.run(app, host=HOST, port=PORT, log_level="warning")
