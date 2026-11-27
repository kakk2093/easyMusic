"""Model backends. Real ones need torch; fake ones are numpy-only stand-ins."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Callable, Protocol

import numpy as np

Progress = Callable[[float, str], None]


class Embedder(Protocol):
    """CLAP-style joint text / audio embedding (L2-normalized rows)."""

    name: str

    def embed_text(self, texts: list[str]) -> np.ndarray: ...

    def embed_audio(self, clips: list[np.ndarray], sr: int, names: list[str]) -> np.ndarray:
        """`clips`: mono float32 arrays at `sr`; `names`: file paths (used only by the fake)."""
        ...


class Separator(Protocol):
    name: str
    #: Stem names in output order.
    stems: tuple[str, ...]

    def separate(self, audio: np.ndarray, sr: int, progress: Progress) -> tuple[dict[str, np.ndarray], int]: ...


class Generator(Protocol):
    name: str

    def generate(self, prompt: str, seconds: float, seed: int, progress: Progress) -> tuple[np.ndarray, int]: ...


@dataclass
class Backends:
    embedder: Callable[[], Embedder]
    separator: Callable[[], Separator]
    generator: Callable[[], Generator]
    device: str
    fake: bool


def load_backends(fake: bool) -> Backends:
    if fake:
        from . import fake as f

        return Backends(f.FakeEmbedder, f.FakeSeparator, f.FakeGenerator, device="cpu (fake models)", fake=True)
    from . import real

    return real.backends()
