"""Tiny deterministic stand-ins for the real models (tests, demos without a GPU).

- FakeEmbedder: bag of hashed words; an audio file "means" the words of its path,
  so searching "kick" finds files named like kicks.
- FakeSeparator: crude filter split into drums / bass / vocals / other.
- FakeGenerator: a synthesized drum loop of the requested length.
"""

from __future__ import annotations

import re
import zlib

import numpy as np

from . import Progress

DIM = 128


def _words(text: str) -> list[str]:
    return [w for w in re.split(r"[^a-z0-9]+", text.lower()) if w and not w.isdigit()]


def _bag(words: list[str]) -> np.ndarray:
    v = np.zeros(DIM, dtype=np.float32)
    for w in words:
        v[zlib.crc32(w.encode()) % DIM] += 1.0
    n = np.linalg.norm(v)
    return v / n if n > 0 else v


class FakeEmbedder:
    name = "fake-clap"

    def embed_text(self, texts: list[str]) -> np.ndarray:
        return np.stack([_bag(_words(t)) for t in texts])

    def embed_audio(self, clips: list[np.ndarray], sr: int, names: list[str]) -> np.ndarray:
        return np.stack([_bag(_words(n)) for n in names])


def _smooth(x: np.ndarray, width: int) -> np.ndarray:
    k = np.ones(width, dtype=np.float32) / width
    return np.stack([np.convolve(ch, k, mode="same") for ch in x])


class FakeSeparator:
    name = "fake-demucs"
    stems = ("drums", "bass", "other", "vocals")

    def separate(self, audio: np.ndarray, sr: int, progress: Progress) -> tuple[dict[str, np.ndarray], int]:
        progress(0.2, "Splitting (fake)")
        low = _smooth(audio, max(1, sr // 200))  # below ~200 Hz
        high = audio - _smooth(audio, max(1, sr // 4000))  # above ~4 kHz
        mid = audio - low - high
        progress(0.9, "Writing stems")
        return {"drums": high, "bass": low, "other": mid * 0.8, "vocals": mid * 0.2}, sr


class FakeGenerator:
    name = "fake-musicgen"

    def generate(self, prompt: str, seconds: float, seed: int, progress: Progress) -> tuple[np.ndarray, int]:
        sr = 32000
        rng = np.random.default_rng(seed + zlib.crc32(prompt.encode()))
        n = int(seconds * sr)
        out = np.zeros(n, dtype=np.float32)
        beat = n // max(1, round(seconds * 2))  # pretend 120 BPM quarter notes
        t = np.arange(int(0.25 * sr)) / sr
        kick = np.sin(2 * np.pi * (50 + 90 * np.exp(-t * 30)) * t) * np.exp(-t * 12)
        hat = rng.standard_normal(int(0.04 * sr)).astype(np.float32) * np.exp(-np.arange(int(0.04 * sr)) / (0.01 * sr)) * 0.3
        for i in range(0, n, beat):
            out[i : i + len(kick)] += kick[: n - i]
            j = i + beat // 2
            if j < n:
                out[j : j + len(hat)] += hat[: n - j]
            progress(min(0.95, i / n), "Generating (fake)")
        return np.stack([out, out]) * 0.7, sr
