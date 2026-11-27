"""easyMusic AI service: optional helpers that run locally next to the app.

- sample search by description (CLAP)
- stem separation (Demucs)
- loop generation (MusicGen)

The app works fully without it. Everything runs on this machine; nothing is
sent anywhere. Models are loaded lazily and only one at a time sits in GPU
memory (the target laptop has 4 GB of VRAM).
"""

__version__ = "0.1.0"
