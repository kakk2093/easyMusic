"""Run the service:  python -m easymusic_ai  (add EASYMUSIC_AI_FAKE=1 for fake models)."""

import uvicorn

from .config import load
from .server import create_app


def main() -> None:
    cfg = load()
    print(f"easyMusic AI on http://{cfg.host}:{cfg.port}  (fake models: {cfg.fake})")
    uvicorn.run(create_app(cfg), host=cfg.host, port=cfg.port, log_level="info")


if __name__ == "__main__":
    main()
