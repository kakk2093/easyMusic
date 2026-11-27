"""Audio helpers: read / write / resample, and making seamless loops.

Arrays are float32 shaped (channels, samples).
"""

from __future__ import annotations

import io
from pathlib import Path

import numpy as np
import soundfile as sf
import soxr

AUDIO_EXTENSIONS = {".wav", ".wave", ".aif", ".aiff", ".flac", ".ogg", ".mp3"}


def read_audio(source: bytes | str | Path, max_seconds: float | None = None) -> tuple[np.ndarray, int]:
    """Decode a file (path or bytes) to float32 (channels, samples)."""
    f = io.BytesIO(source) if isinstance(source, bytes) else str(source)
    with sf.SoundFile(f) as snd:
        frames = -1 if max_seconds is None else int(max_seconds * snd.samplerate)
        data = snd.read(frames=frames, dtype="float32", always_2d=True)
        return np.ascontiguousarray(data.T), snd.samplerate


def resample(audio: np.ndarray, sr_from: int, sr_to: int) -> np.ndarray:
    if sr_from == sr_to:
        return audio
    return np.ascontiguousarray(soxr.resample(audio.T, sr_from, sr_to).T.astype(np.float32))


def to_mono(audio: np.ndarray) -> np.ndarray:
    return audio.mean(axis=0) if audio.ndim == 2 else audio


def to_stereo(audio: np.ndarray) -> np.ndarray:
    if audio.ndim == 1:
        audio = audio[None, :]
    return np.repeat(audio, 2, axis=0) if audio.shape[0] == 1 else audio[:2]


def wav_bytes(audio: np.ndarray, sr: int) -> bytes:
    """24-bit PCM WAV."""
    buf = io.BytesIO()
    sf.write(buf, np.clip(audio.T, -1, 1), sr, format="WAV", subtype="PCM_24")
    return buf.getvalue()


def write_wav(path: Path, audio: np.ndarray, sr: int) -> None:
    path.write_bytes(wav_bytes(audio, sr))


def make_loop(audio: np.ndarray, sr: int, seconds: float, fade: float = 0.01) -> np.ndarray:
    """
    Cut `seconds` of audio so it loops without a click: the material right
    after the loop end is crossfaded into the loop start. If the audio is too
    short it is padded with silence.
    """
    n = int(round(seconds * sr))
    f = max(1, int(fade * sr))
    if audio.shape[1] < n + f:
        audio = np.pad(audio, ((0, 0), (0, n + f - audio.shape[1])))
    loop = audio[:, :n].copy()
    ramp = np.linspace(0.0, 1.0, f, dtype=np.float32)
    loop[:, :f] = loop[:, :f] * ramp + audio[:, n : n + f] * (1 - ramp)
    peak = float(np.max(np.abs(loop))) if loop.size else 0.0
    if peak > 0.99:
        loop *= 0.99 / peak
    return loop


def is_audio(path: Path) -> bool:
    return path.suffix.lower() in AUDIO_EXTENSIONS and not path.name.startswith(".")
