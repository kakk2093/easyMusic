"""Real models: CLAP (search), Demucs (stems), MusicGen (loops).

The laptop GPU has 4 GB, so `GpuSlot` keeps only one model on the GPU: asking
for another one unloads the previous. Everything falls back to the CPU when
CUDA is missing (slow, but it works).
"""

from __future__ import annotations

import gc
import threading
from typing import Any, Callable

import numpy as np

from . import Backends, Progress
from ..audio import resample, to_stereo

try:
    import torch
except ImportError as e:  # pragma: no cover - depends on the install
    raise RuntimeError(
        "PyTorch is not installed. Install the ML requirements (see ai-service/README.md) "
        "or start with EASYMUSIC_AI_FAKE=1."
    ) from e

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"


def device_label() -> str:
    if DEVICE == "cuda":
        p = torch.cuda.get_device_properties(0)
        return f"cuda: {p.name}, {p.total_memory / 2**30:.1f} GB"
    return "cpu"


class GpuSlot:
    """Holds at most one loaded model; loading another frees the GPU first."""

    def __init__(self) -> None:
        self._name: str | None = None
        self._model: Any = None
        self._lock = threading.Lock()

    def get(self, name: str, load: Callable[[], Any]) -> Any:
        with self._lock:
            if self._name != name:
                self._model = None
                self._name = None
                gc.collect()
                if DEVICE == "cuda":
                    torch.cuda.empty_cache()
                self._model = load()
                self._name = name
            return self._model


SLOT = GpuSlot()


def pretrained(cls: Any, model_id: str, **kwargs: Any) -> Any:
    """Load from the local Hugging Face cache first (works offline, no network checks);
    download only when the weights are not there yet."""
    try:
        return cls.from_pretrained(model_id, local_files_only=True, **kwargs)
    except OSError:
        return cls.from_pretrained(model_id, **kwargs)


# ---------------------------------------------------------------- CLAP

CLAP_ID = "laion/clap-htsat-unfused"
CLAP_SR = 48000


class ClapEmbedder:
    name = CLAP_ID

    def _model(self) -> tuple[Any, Any]:
        def load() -> tuple[Any, Any]:
            from transformers import ClapModel, ClapProcessor

            model = pretrained(ClapModel, CLAP_ID).to(DEVICE).eval()
            return model, pretrained(ClapProcessor, CLAP_ID)

        return SLOT.get("clap", load)

    @staticmethod
    def _norm(x: Any) -> np.ndarray:
        # transformers 4 returns a tensor, transformers 5 an output object.
        if not isinstance(x, torch.Tensor):
            x = getattr(x, "pooler_output", None) if getattr(x, "pooler_output", None) is not None else x[0]
        v = x.detach().float().cpu().numpy()
        return v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9)

    def embed_text(self, texts: list[str]) -> np.ndarray:
        model, proc = self._model()
        inputs = proc(text=texts, return_tensors="pt", padding=True).to(DEVICE)
        with torch.no_grad():
            return self._norm(model.get_text_features(**inputs))

    def embed_audio(self, clips: list[np.ndarray], sr: int, names: list[str]) -> np.ndarray:
        model, proc = self._model()
        clips48 = [resample(c[None, :], sr, CLAP_SR)[0] for c in clips]
        try:
            inputs = proc(audio=clips48, sampling_rate=CLAP_SR, return_tensors="pt")
        except TypeError:  # older transformers call it `audios`
            inputs = proc(audios=clips48, sampling_rate=CLAP_SR, return_tensors="pt")
        inputs = {k: v.to(DEVICE) for k, v in inputs.items()}
        with torch.no_grad():
            return self._norm(model.get_audio_features(**inputs))


# ---------------------------------------------------------------- Demucs


class DemucsSeparator:
    name = "htdemucs"
    stems = ("drums", "bass", "other", "vocals")

    def _model(self) -> Any:
        def load() -> Any:
            from demucs.pretrained import get_model

            return get_model("htdemucs").to(DEVICE).eval()

        return SLOT.get("demucs", load)

    def separate(self, audio: np.ndarray, sr: int, progress: Progress) -> tuple[dict[str, np.ndarray], int]:
        from demucs.apply import apply_model

        progress(0.05, "Loading Demucs")
        model = self._model()
        msr = model.samplerate
        wav = torch.from_numpy(resample(to_stereo(audio), sr, msr))
        ref = wav.mean(0)
        mean, std = ref.mean(), ref.std() + 1e-8
        progress(0.15, "Separating stems")
        with torch.no_grad():
            # split=True processes ~8 s segments, which keeps VRAM use low on 4 GB cards.
            out = apply_model(model, ((wav - mean) / std)[None], device=DEVICE, split=True, overlap=0.25, progress=False)[0]
        out = out * std + mean
        progress(0.9, "Writing stems")
        return {name: out[i].cpu().numpy().astype(np.float32) for i, name in enumerate(model.sources)}, msr


# ---------------------------------------------------------------- MusicGen

MUSICGEN_ID = "facebook/musicgen-small"


class MusicGenGenerator:
    name = MUSICGEN_ID

    def _model(self) -> tuple[Any, Any]:
        def load() -> tuple[Any, Any]:
            from transformers import AutoProcessor, MusicgenForConditionalGeneration

            dtype = torch.float16 if DEVICE == "cuda" else torch.float32
            model = pretrained(MusicgenForConditionalGeneration, MUSICGEN_ID, dtype=dtype).to(DEVICE).eval()
            return model, pretrained(AutoProcessor, MUSICGEN_ID)

        return SLOT.get("musicgen", load)

    def generate(self, prompt: str, seconds: float, seed: int, progress: Progress) -> tuple[np.ndarray, int]:
        progress(0.05, "Loading MusicGen")
        model, proc = self._model()
        sr = int(model.config.audio_encoder.sampling_rate)
        frame_rate = int(model.config.audio_encoder.frame_rate)
        inputs = proc(text=[prompt], padding=True, return_tensors="pt").to(DEVICE)
        torch.manual_seed(seed)
        progress(0.15, "Generating")
        with torch.no_grad():
            out = model.generate(
                **inputs,
                do_sample=True,
                guidance_scale=3.0,
                max_new_tokens=int(seconds * frame_rate) + 4,
            )
        audio = out[0].float().cpu().numpy()
        return to_stereo(audio), sr


def backends() -> Backends:
    return Backends(ClapEmbedder, DemucsSeparator, MusicGenGenerator, device=device_label(), fake=False)
