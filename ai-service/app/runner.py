"""Starts and finds the local models (llama.cpp), which run on this computer only.

`npm run ai:models` puts the program and two model files into models/. Without them nothing starts
here, and the tutor quotes the notes instead of explaining them.
"""

from __future__ import annotations

import atexit
import os
import re
import secrets
import subprocess
import threading
import time
from pathlib import Path

import httpx

MODELS = Path(os.getenv("MODELS_DIR", str(Path(__file__).resolve().parents[2] / "models")))
ENABLED = os.getenv("LOCAL_AI", "on").lower() not in {"off", "0", "false"}
SERVER = MODELS / "llama" / ("llama-server.exe" if os.name == "nt" else "llama-server")

# name, file, port, arguments. The name is how a server that is already running is recognised.
CHAT = ("smartlearn-chat", MODELS / "Qwen3.5-4B-Q4_K_M.gguf", int(os.getenv("LOCAL_CHAT_PORT", "8091")))
EMBED = ("smartlearn-embed", MODELS / "bge-small-en-v1.5-q8_0.gguf", int(os.getenv("LOCAL_EMBED_PORT", "8092")))
ARGS = {
    # Two students at a time, each with room for four passages, the question and the answer.
    # The model goes straight to the graphics card and keeps nothing extra in memory.
    "smartlearn-chat": ["--ctx-size", "12288", "--parallel", "2", "--n-gpu-layers", "99", "--jinja", "--load-mode", "dio", "--cache-ram", "0"],
    "smartlearn-embed": ["--embedding", "--pooling", "cls", "--ctx-size", "2048", "--n-gpu-layers", "0", "--ubatch-size", "2048"],
}

_children: list[subprocess.Popen[bytes]] = []
_ready: dict[str, float] = {}


def url(server: tuple[str, Path, int]) -> str:
    return f"http://127.0.0.1:{server[2]}"


def headers() -> dict[str, str]:
    """A private key, made once. Without it any web page open on this computer could use the model."""
    file = MODELS / ".key"
    if not file.exists():
        file.write_text(secrets.token_urlsafe(32), encoding="ascii")
    return {"Authorization": f"Bearer {file.read_text(encoding='ascii').strip()}"}


def loading() -> bool:
    """The model has been started and is not ready yet."""
    return any(child.poll() is None for child in _children) and CHAT[1].exists() and not ready(CHAT)


def ready(server: tuple[str, Path, int]) -> bool:
    """True when our own model answers on its port. Another program there is never used."""
    if not ENABLED:
        return False
    name = server[0]
    if time.monotonic() - _ready.get(name, -99) < 10:
        return True
    try:
        if httpx.get(f"{url(server)}/health", timeout=1.5).status_code != 200:
            return False
        models = httpx.get(f"{url(server)}/v1/models", headers=headers(), timeout=1.5).json()["data"]
    except Exception:
        return False
    if not any(model.get("id") == name for model in models):
        return False
    _ready[name] = time.monotonic()
    return True


def graphics_card() -> list[str]:
    """Name the separate graphics card. Laptops list the slow built-in one first."""
    try:
        out = subprocess.run([str(SERVER), "--list-devices"], capture_output=True, text=True, timeout=20, creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
    except Exception:
        return []
    for line in (out.stdout + out.stderr).splitlines():
        match = re.match(r"\s*(\w+\d+): (.*)", line)
        if match and re.search(r"nvidia|geforce|radeon rx|arc ", match[2], re.IGNORECASE):
            return ["--device", match[1]]
    return []


def start(on_ready=None) -> None:
    """Start what is missing and return at once. Loading the model takes a few seconds."""
    if not ENABLED or not SERVER.exists():
        return
    for server in (EMBED, CHAT):
        name, file, port = server
        if ready(server) or not file.exists():
            continue
        command = [str(SERVER), "--model", str(file), "--alias", name, "--host", "127.0.0.1", "--port", str(port), "--no-ui", "--no-slots", "--cors-origins", "localhost", *ARGS[name]]
        if name == CHAT[0]:
            command += graphics_card()
        log = open(MODELS / f"{name}.log", "wb")
        flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
        _children.append(subprocess.Popen(command, stdout=log, stderr=subprocess.STDOUT, creationflags=flags, env={**os.environ, "LLAMA_API_KEY": headers()["Authorization"][7:]}))
    if on_ready:
        threading.Thread(target=_wait, args=(on_ready,), daemon=True).start()


def _wait(on_ready) -> None:
    for _ in range(120):
        if ready(EMBED):
            on_ready()
            return
        time.sleep(1)


@atexit.register
def stop() -> None:
    for child in _children:
        if child.poll() is None:
            child.terminate()
    _children.clear()
