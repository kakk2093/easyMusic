"""HTTP API used by the easyMusic app. Binds to 127.0.0.1 only."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import numpy as np
from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from . import __version__
from .audio import make_loop, read_audio, resample, wav_bytes
from .backends import Backends, load_backends
from .config import Config
from .config import load as load_config
from .config import use_local_model_dirs
from .jobs import JobContext, JobQueue
from .search import Index, build_index

OUTPUT_SR = 44100
MAX_UPLOAD = 300 * 2**20


class IndexRequest(BaseModel):
    folder: str = Field(min_length=1)


class GenerateRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=400)
    #: Length of the loop; the app computes it from bars and tempo.
    seconds: float = Field(gt=0.5, le=30)
    seed: int = 0


def _safe_name(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "_", name)[:80] or "audio"


def create_app(config: Config | None = None) -> FastAPI:
    cfg = config or load_config()
    use_local_model_dirs()
    cfg.cache_dir.mkdir(parents=True, exist_ok=True)
    jobs = JobQueue(cfg.cache_dir / "jobs")
    state: dict[str, Any] = {"index": None, "indexing": None}
    try:
        backends: Backends | None = load_backends(cfg.fake)
        load_error = ""
    except Exception as e:  # e.g. torch missing: the server still answers /health
        backends = None
        load_error = str(e)

    app = FastAPI(title="easyMusic AI", version=__version__)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(cfg.origins),
        allow_methods=["GET", "POST"],
        allow_headers=["*"],
    )

    def need_backends() -> Backends:
        if backends is None:
            raise HTTPException(503, f"Models are not available: {load_error}")
        return backends

    @app.get("/health")
    def health() -> dict[str, Any]:
        index: Index | None = state["index"]
        return {
            "ok": backends is not None,
            "version": __version__,
            "fake": cfg.fake,
            "device": backends.device if backends else None,
            "error": load_error or None,
            "features": {"search": backends is not None, "separate": backends is not None, "generate": backends is not None},
            "index": {"folder": str(index.folder), "files": len(index.paths)} if index else None,
            "indexing": state["indexing"],
        }

    # ------------------------------------------------------------ search

    @app.post("/index")
    def index_folder(req: IndexRequest) -> dict[str, Any]:
        b = need_backends()
        folder = Path(req.folder).expanduser()
        if not folder.is_dir():
            raise HTTPException(400, f"Folder not found: {folder}")

        def run(ctx: JobContext) -> dict[str, Any]:
            idx = build_index(folder, b.embedder(), cfg.cache_dir, ctx.progress)
            state["index"] = idx
            return {"folder": str(idx.folder), "files": len(idx.paths)}

        job = jobs.submit("index", run)
        state["indexing"] = job.id
        return job.public()

    @app.get("/search")
    def search(q: str = Query(min_length=1, max_length=200), k: int = Query(30, ge=1, le=200)) -> dict[str, Any]:
        b = need_backends()
        index: Index | None = state["index"]
        if index is None:
            raise HTTPException(409, "No sample folder is indexed yet")
        vec = b.embedder().embed_text([q])[0]
        return {
            "folder": str(index.folder),
            "results": [{"path": p, "score": round(s, 4)} for p, s in index.search(vec, k)],
        }

    @app.get("/library/file")
    def library_file(path: str) -> FileResponse:
        index: Index | None = state["index"]
        if index is None:
            raise HTTPException(409, "No sample folder is indexed yet")
        full = (index.folder / path).resolve()
        # Only files inside the indexed folder.
        if index.folder not in full.parents or not full.is_file():
            raise HTTPException(404, "Not found")
        return FileResponse(full)

    # ------------------------------------------------------------ stems

    @app.post("/separate")
    async def separate(file: UploadFile = File(...)) -> dict[str, Any]:
        b = need_backends()
        data = await file.read()
        if len(data) > MAX_UPLOAD:
            raise HTTPException(413, "File too large")
        try:
            audio, sr = read_audio(data)
        except Exception as e:
            raise HTTPException(400, f"Cannot read audio: {e}") from e
        stem = _safe_name(Path(file.filename or "song").stem)

        def run(ctx: JobContext) -> dict[str, Any]:
            stems, out_sr = b.separator().separate(audio, sr, ctx.progress)
            for name, wav in stems.items():
                ctx.add_file(f"{stem}-{name}.wav", wav_bytes(resample(wav, out_sr, OUTPUT_SR), OUTPUT_SR))
            return {"stems": list(stems), "seconds": round(audio.shape[1] / sr, 2)}

        return jobs.submit("separate", run).public()

    # ------------------------------------------------------------ loops

    @app.post("/generate")
    def generate(req: GenerateRequest) -> dict[str, Any]:
        b = need_backends()

        def run(ctx: JobContext) -> dict[str, Any]:
            # Generate a little more, then cut an exact, click-free loop.
            audio, sr = b.generator().generate(req.prompt, req.seconds + 1.0, req.seed, ctx.progress)
            loop = make_loop(resample(audio, sr, OUTPUT_SR), OUTPUT_SR, req.seconds)
            name = f"{_safe_name(req.prompt)[:60]}-{req.seed}.wav"
            ctx.add_file(name, wav_bytes(loop, OUTPUT_SR))
            peak = float(np.max(np.abs(loop))) if loop.size else 0.0
            return {"file": name, "seconds": req.seconds, "peak": round(peak, 3)}

        return jobs.submit("generate", run).public()

    # ------------------------------------------------------------ jobs

    @app.get("/jobs/{job_id}")
    def job_status(job_id: str) -> dict[str, Any]:
        job = jobs.get(job_id)
        if not job:
            raise HTTPException(404, "No such job")
        if state["indexing"] == job_id and job.status in {"done", "error"}:
            state["indexing"] = None
        return job.public()

    @app.get("/jobs/{job_id}/files/{name}")
    def job_file(job_id: str, name: str) -> FileResponse:
        job = jobs.get(job_id)
        if not job or name not in job.files:
            raise HTTPException(404, "No such file")
        return FileResponse(job.files[name], media_type="audio/wav", filename=name)

    app.state.jobs = jobs
    app.state.config = cfg
    return app
