"""API tests with the fake models (no torch, no GPU, no downloads)."""

from __future__ import annotations

import io
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
from fastapi.testclient import TestClient

from easymusic_ai.audio import make_loop
from easymusic_ai.config import Config
from easymusic_ai.server import create_app

SR = 44100


def tone(seconds: float, freq: float = 220.0) -> np.ndarray:
    t = np.arange(int(seconds * SR)) / SR
    return (0.5 * np.sin(2 * np.pi * freq * t)).astype(np.float32)


def wav(data: np.ndarray, sr: int = SR) -> bytes:
    buf = io.BytesIO()
    sf.write(buf, data, sr, format="WAV", subtype="PCM_16")
    return buf.getvalue()


@pytest.fixture()
def client(tmp_path: Path) -> TestClient:
    app = create_app(Config(fake=True, cache_dir=tmp_path / "cache"))
    c = TestClient(app)
    c.jobs = app.state.jobs  # type: ignore[attr-defined]
    return c


@pytest.fixture()
def samples(tmp_path: Path) -> Path:
    root = tmp_path / "samples"
    for rel in ["Drums/Kicks/deep_kick_01.wav", "Drums/Hats/closed_hat_tight.wav", "Loops/acid_bass_loop_125.wav", "notes.txt"]:
        p = root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(wav(tone(0.3)) if p.suffix == ".wav" else b"not audio")
    return root


def finish(client: TestClient, job: dict) -> dict:
    client.jobs.wait(job["id"])
    return client.get(f"/jobs/{job['id']}").json()


def test_health_reports_fake_models(client: TestClient) -> None:
    h = client.get("/health").json()
    assert h["ok"] and h["fake"]
    assert h["features"] == {"search": True, "separate": True, "generate": True}
    assert h["index"] is None


def test_cors_allows_the_dev_server_only(client: TestClient) -> None:
    ok = client.get("/health", headers={"Origin": "http://localhost:5173"})
    assert ok.headers.get("access-control-allow-origin") == "http://localhost:5173"
    bad = client.get("/health", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in bad.headers


def test_index_and_search(client: TestClient, samples: Path) -> None:
    assert client.get("/search", params={"q": "kick"}).status_code == 409
    job = finish(client, client.post("/index", json={"folder": str(samples)}).json())
    assert job["status"] == "done", job
    assert job["result"]["files"] == 3  # notes.txt is skipped
    res = client.get("/search", params={"q": "deep kick"}).json()["results"]
    assert res[0]["path"] == "Drums/Kicks/deep_kick_01.wav"
    res = client.get("/search", params={"q": "acid bass"}).json()["results"]
    assert res[0]["path"] == "Loops/acid_bass_loop_125.wav"
    assert client.get("/health").json()["index"]["files"] == 3


def test_library_file_stays_inside_the_folder(client: TestClient, samples: Path) -> None:
    finish(client, client.post("/index", json={"folder": str(samples)}).json())
    ok = client.get("/library/file", params={"path": "Drums/Kicks/deep_kick_01.wav"})
    assert ok.status_code == 200 and ok.content[:4] == b"RIFF"
    assert client.get("/library/file", params={"path": "../cache/x"}).status_code == 404
    assert client.get("/library/file", params={"path": "notes.txt/../../../etc"}).status_code == 404


def test_reindex_reuses_cached_vectors(client: TestClient, samples: Path) -> None:
    finish(client, client.post("/index", json={"folder": str(samples)}).json())
    second = finish(client, client.post("/index", json={"folder": str(samples)}).json())
    assert "0 new files" in second["message"] or second["progress"] == 1.0


def test_index_rejects_missing_folder(client: TestClient, tmp_path: Path) -> None:
    assert client.post("/index", json={"folder": str(tmp_path / "nope")}).status_code == 400


def test_separate_returns_four_stems(client: TestClient) -> None:
    stereo = np.stack([tone(1.0, 110), tone(1.0, 3000)], axis=1)
    job = client.post("/separate", files={"file": ("my song.wav", wav(stereo), "audio/wav")}).json()
    job = finish(client, job)
    assert job["status"] == "done", job
    assert sorted(job["files"]) == sorted(f"my_song-{s}.wav" for s in ["drums", "bass", "other", "vocals"])
    data = client.get(f"/jobs/{job['id']}/files/my_song-bass.wav").content
    audio, sr = sf.read(io.BytesIO(data))
    assert sr == 44100 and audio.shape == (44100, 2)


def test_separate_rejects_garbage(client: TestClient) -> None:
    r = client.post("/separate", files={"file": ("x.wav", b"nope", "audio/wav")})
    assert r.status_code == 400


def test_generate_makes_an_exact_loop(client: TestClient) -> None:
    job = finish(client, client.post("/generate", json={"prompt": "house drums", "seconds": 3.87, "seed": 2}).json())
    assert job["status"] == "done", job
    name = job["result"]["file"]
    audio, sr = sf.read(io.BytesIO(client.get(f"/jobs/{job['id']}/files/{name}").content))
    assert sr == 44100
    assert len(audio) == round(3.87 * 44100)
    assert np.max(np.abs(audio)) <= 1.0


def test_generate_validates_input(client: TestClient) -> None:
    assert client.post("/generate", json={"prompt": "", "seconds": 4}).status_code == 422
    assert client.post("/generate", json={"prompt": "x", "seconds": 99}).status_code == 422


def test_unknown_job(client: TestClient) -> None:
    assert client.get("/jobs/nope").status_code == 404
    assert client.get("/jobs/nope/files/x.wav").status_code == 404


def test_make_loop_is_seamless() -> None:
    sr = 1000
    audio = np.tile(np.sin(np.linspace(0, 2 * np.pi * 7, 1500, dtype=np.float32)), (2, 1))
    loop = make_loop(audio, sr, 1.0)
    assert loop.shape == (2, 1000)
    # The end of the loop runs into its start without a jump.
    assert abs(float(loop[0, -1]) - float(loop[0, 0])) < 0.1
    short = make_loop(audio[:, :100], sr, 1.0)
    assert short.shape == (2, 1000)
