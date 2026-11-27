"""Sample search by description: an index of CLAP audio embeddings for one folder."""

from __future__ import annotations

import hashlib
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import numpy as np

from .audio import is_audio, read_audio, resample, to_mono
from .backends import Embedder

#: Seconds of each file that go into its embedding (samples are short; loops start strong).
CLIP_SECONDS = 10.0
EMBED_SR = 48000
BATCH = 8
MAX_FILES = 20000


@dataclass
class Index:
    folder: Path
    paths: list[str]  # relative, with forward slashes
    vectors: np.ndarray  # (n, dim), L2-normalized
    model: str

    def search(self, query_vec: np.ndarray, k: int) -> list[tuple[str, float]]:
        if not self.paths:
            return []
        scores = self.vectors @ query_vec
        order = np.argsort(-scores)[:k]
        return [(self.paths[i], float(scores[i])) for i in order]


def list_audio(folder: Path) -> list[Path]:
    out: list[Path] = []
    for root, dirs, files in os.walk(folder):
        dirs[:] = sorted(d for d in dirs if not d.startswith("."))
        for name in sorted(files):
            p = Path(root) / name
            if is_audio(p):
                out.append(p)
                if len(out) >= MAX_FILES:
                    return out
    return out


def _cache_file(cache_dir: Path, folder: Path, model: str) -> Path:
    key = hashlib.sha1(f"{folder.resolve()}|{model}".encode()).hexdigest()[:16]
    return cache_dir / f"index-{key}.npz"


def build_index(
    folder: Path,
    embedder: Embedder,
    cache_dir: Path,
    progress: Callable[[float, str], None],
) -> Index:
    """
    Embed every audio file in `folder` (recursively). Files whose size and
    modification time did not change since the last run reuse their cached vector.
    """
    folder = folder.resolve()
    if not folder.is_dir():
        raise FileNotFoundError(f"Not a folder: {folder}")
    files = list_audio(folder)
    cache = _cache_file(cache_dir, folder, embedder.name)
    old: dict[str, tuple[str, np.ndarray]] = {}
    if cache.exists():
        data = np.load(cache, allow_pickle=False)
        for p, stamp, v in zip(data["paths"], data["stamps"], data["vectors"]):
            old[str(p)] = (str(stamp), v)

    paths: list[str] = []
    stamps: list[str] = []
    vectors: list[np.ndarray | None] = []
    todo: list[int] = []
    for f in files:
        rel = f.relative_to(folder).as_posix()
        st = f.stat()
        stamp = f"{st.st_size}:{int(st.st_mtime)}"
        paths.append(rel)
        stamps.append(stamp)
        hit = old.get(rel)
        if hit and hit[0] == stamp:
            vectors.append(hit[1])
        else:
            vectors.append(None)
            todo.append(len(paths) - 1)

    failed: set[int] = set()
    for b in range(0, len(todo), BATCH):
        batch = todo[b : b + BATCH]
        clips: list[np.ndarray] = []
        ok: list[int] = []
        for i in batch:
            try:
                audio, sr = read_audio(folder / paths[i], max_seconds=CLIP_SECONDS)
                clips.append(resample(to_mono(audio)[None, :], sr, EMBED_SR)[0])
                ok.append(i)
            except Exception:  # unreadable file: skip it, keep indexing
                failed.add(i)
        if ok:
            vecs = embedder.embed_audio(clips, EMBED_SR, [paths[i] for i in ok])
            for i, v in zip(ok, vecs):
                vectors[i] = v
        progress((b + len(batch)) / max(1, len(todo)), f"Indexed {min(b + BATCH, len(todo))} of {len(todo)} new files")

    keep = [i for i in range(len(paths)) if vectors[i] is not None and i not in failed]
    index = Index(
        folder=folder,
        paths=[paths[i] for i in keep],
        vectors=np.stack([vectors[i] for i in keep]).astype(np.float32) if keep else np.zeros((0, 1), np.float32),
        model=embedder.name,
    )
    cache.parent.mkdir(parents=True, exist_ok=True)
    np.savez(
        cache,
        paths=np.array(index.paths),
        stamps=np.array([stamps[i] for i in keep]),
        vectors=index.vectors,
    )
    return index
