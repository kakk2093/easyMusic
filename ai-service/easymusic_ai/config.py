"""Settings from environment variables, with defaults for a local laptop."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path


def _flag(name: str) -> bool:
    return os.environ.get(name, "").strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Config:
    host: str = "127.0.0.1"
    port: int = 8765
    #: Use tiny deterministic stand-ins instead of the real models (tests, demos, no GPU).
    fake: bool = False
    #: Where job results and search indexes are kept.
    cache_dir: Path = Path.home() / ".easymusic-ai"
    #: Browser origins allowed to call the service (the Vite dev server, previews, Tauri).
    origins: tuple[str, ...] = field(
        default_factory=lambda: (
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:4173",
            "http://127.0.0.1:4173",
            "tauri://localhost",
            "http://tauri.localhost",
        )
    )


def load() -> Config:
    extra = tuple(o.strip() for o in os.environ.get("EASYMUSIC_AI_ORIGINS", "").split(",") if o.strip())
    base = Config()
    return Config(
        host=os.environ.get("EASYMUSIC_AI_HOST", base.host),
        port=int(os.environ.get("EASYMUSIC_AI_PORT", base.port)),
        fake=_flag("EASYMUSIC_AI_FAKE"),
        cache_dir=Path(os.environ.get("EASYMUSIC_AI_CACHE", base.cache_dir)),
        origins=base.origins + extra,
    )
