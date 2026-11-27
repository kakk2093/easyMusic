"""Background jobs. One worker thread: the GPU runs one model at a time anyway."""

from __future__ import annotations

import queue
import threading
import time
import traceback
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable


@dataclass
class Job:
    id: str
    kind: str
    status: str = "queued"  # queued | running | done | error
    progress: float = 0.0
    message: str = ""
    #: Result files: name -> path on disk.
    files: dict[str, Path] = field(default_factory=dict)
    result: dict[str, Any] = field(default_factory=dict)
    created: float = field(default_factory=time.time)

    def public(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "kind": self.kind,
            "status": self.status,
            "progress": round(self.progress, 3),
            "message": self.message,
            "files": sorted(self.files),
            "result": self.result,
        }


class JobContext:
    """What a job function gets: a folder for its files and a way to report progress."""

    def __init__(self, job: Job, folder: Path) -> None:
        self.job = job
        self.folder = folder

    def progress(self, value: float, message: str = "") -> None:
        self.job.progress = max(0.0, min(1.0, value))
        if message:
            self.job.message = message

    def add_file(self, name: str, data: bytes) -> None:
        path = self.folder / name
        path.write_bytes(data)
        self.job.files[name] = path


JobFn = Callable[[JobContext], dict[str, Any] | None]


class JobQueue:
    def __init__(self, root: Path, keep: int = 50) -> None:
        self.root = root
        self.keep = keep
        self.jobs: dict[str, Job] = {}
        self._queue: queue.Queue[tuple[Job, JobFn]] = queue.Queue()
        self._lock = threading.Lock()
        self._worker = threading.Thread(target=self._run, daemon=True, name="easymusic-ai-jobs")
        self._worker.start()

    def submit(self, kind: str, fn: JobFn) -> Job:
        job = Job(id=uuid.uuid4().hex[:12], kind=kind)
        with self._lock:
            self.jobs[job.id] = job
            self._prune()
        self._queue.put((job, fn))
        return job

    def get(self, job_id: str) -> Job | None:
        return self.jobs.get(job_id)

    def _prune(self) -> None:
        done = sorted((j for j in self.jobs.values() if j.status in {"done", "error"}), key=lambda j: j.created)
        for j in done[: max(0, len(done) - self.keep)]:
            for p in j.files.values():
                p.unlink(missing_ok=True)
            self.jobs.pop(j.id, None)

    def _run(self) -> None:
        while True:
            job, fn = self._queue.get()
            folder = self.root / job.id
            folder.mkdir(parents=True, exist_ok=True)
            job.status = "running"
            try:
                result = fn(JobContext(job, folder))
                job.result = result or {}
                job.progress = 1.0
                job.status = "done"
            except Exception as e:  # a failed job must not kill the worker
                job.status = "error"
                job.message = f"{type(e).__name__}: {e}"
                traceback.print_exc()

    def wait(self, job_id: str, timeout: float = 30.0) -> Job:
        """Block until a job finishes (tests)."""
        end = time.time() + timeout
        while time.time() < end:
            job = self.jobs[job_id]
            if job.status in {"done", "error"}:
                return job
            time.sleep(0.02)
        raise TimeoutError(job_id)
