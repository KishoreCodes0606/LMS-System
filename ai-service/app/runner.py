"""Starts and finds the local models (llama.cpp), which run on this computer only.

`npm run ai:models` puts the program and two model files into models/. Without them nothing starts
here, and the tutor quotes the notes instead of explaining them.
"""

from __future__ import annotations

import atexit
import os
import re
import secrets
import shlex
import subprocess
import threading
import time
from pathlib import Path

import httpx

MODELS = Path(os.getenv("MODELS_DIR", str(Path(__file__).resolve().parents[2] / "models")))
ENABLED = os.getenv("LOCAL_AI", "on").lower() not in {"off", "0", "false"}
SERVER = Path(os.getenv("LLAMA_SERVER") or MODELS / "llama" / ("llama-server.exe" if os.name == "nt" else "llama-server"))

# name, file, port. The name is how a server that is already running is recognised.
CHAT = ("smartlearn-chat", MODELS / os.getenv("LOCAL_CHAT_MODEL", "Qwen3.5-4B-Q4_K_M.gguf"), int(os.getenv("LOCAL_CHAT_PORT", "8091")))
EMBED = ("smartlearn-embed", MODELS / "bge-small-en-v1.5-q8_0.gguf", int(os.getenv("LOCAL_EMBED_PORT", "8092")))

# auto takes the separate graphics card, cpu none, and anything else is a name from `llama-server --list-devices`.
DEVICE = os.getenv("LOCAL_DEVICE", "auto").strip()
# How many people are answered at the same time. They share the context.
SEATS = max(1, int(os.getenv("LOCAL_SEATS", "2")))
# Room for four passages, the question and the answer of everybody together. Below 4096 for each, long answers are cut off.
CONTEXT = int(os.getenv("LOCAL_CONTEXT", "12288"))
# Parts of the model on the graphics card. All of them when they fit.
GPU_LAYERS = "0" if DEVICE.lower() == "cpu" else os.getenv("LOCAL_GPU_LAYERS", "99")
THREADS = ["--threads", os.environ["LOCAL_THREADS"]] if os.getenv("LOCAL_THREADS") else []
ARGS = {
    # The model goes straight to the graphics card and keeps nothing extra in memory.
    "smartlearn-chat": ["--ctx-size", str(CONTEXT), "--parallel", str(SEATS), "--n-gpu-layers", GPU_LAYERS, "--jinja", "--cache-ram", "0",
                        *(["--load-mode", "dio"] if GPU_LAYERS != "0" else []), *THREADS, *shlex.split(os.getenv("LOCAL_EXTRA_ARGS", ""))],
    "smartlearn-embed": ["--embedding", "--pooling", "cls", "--ctx-size", "2048", "--n-gpu-layers", "0", "--ubatch-size", "2048", *THREADS],
}

# In Docker each model runs in a container of its own. Then nothing is started here.
ELSEWHERE = {CHAT[0]: os.getenv("LOCAL_CHAT_URL", "").rstrip("/"), EMBED[0]: os.getenv("LOCAL_EMBED_URL", "").rstrip("/")}

_children: list[subprocess.Popen[bytes]] = []
_ready: dict[str, float] = {}
_seen: dict[str, str] = {}


def url(server: tuple[str, Path, int]) -> str:
    return ELSEWHERE[server[0]] or f"http://127.0.0.1:{server[2]}"


def headers() -> dict[str, str]:
    """A private key, made once. Without it any web page open on this computer could use the model."""
    if key := os.getenv("LOCAL_AI_KEY"):
        return {"Authorization": f"Bearer {key}"}
    file = MODELS / ".key"
    if not file.exists():
        file.write_text(secrets.token_urlsafe(32), encoding="ascii")
    return {"Authorization": f"Bearer {file.read_text(encoding='ascii').strip()}"}


def loading() -> bool:
    """The model has been started and is not ready yet."""
    if ELSEWHERE[CHAT[0]]:
        return _seen.get(CHAT[0]) == "loading"
    return any(child.poll() is None for child in _children) and CHAT[1].exists() and not ready(CHAT)


def ready(server: tuple[str, Path, int]) -> bool:
    """True when our own model answers on its port. Another program there is never used."""
    if not ENABLED:
        return False
    name = server[0]
    if ELSEWHERE[name]:
        return _seen.get(name) == "ready"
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
    if DEVICE.lower() == "cpu":
        return ["--device", "none"]
    if DEVICE.lower() != "auto":
        return ["--device", DEVICE]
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
    if not ENABLED:
        return
    if any(ELSEWHERE.values()):
        threading.Thread(target=_watch, args=(on_ready,), daemon=True).start()
        return
    if not SERVER.exists():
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


def _look(server: tuple[str, Path, int]) -> str:
    """ready, loading or off. Looking for a container that does not run takes seconds."""
    try:
        if httpx.get(f"{url(server)}/health", timeout=3).status_code == 503:
            return "loading"
        models = httpx.get(f"{url(server)}/v1/models", headers=headers(), timeout=3).json()["data"]
        return "ready" if any(model.get("id") == server[0] for model in models) else "off"
    except Exception:
        return "off"


def _watch(on_ready) -> None:
    """Models in other containers come and go. This asks in the background, so that no student waits for the answer."""
    while True:
        for server in (EMBED, CHAT):
            before, _seen[server[0]] = _seen.get(server[0]), _look(server)
            if server is EMBED and on_ready and before != "ready" and _seen[server[0]] == "ready":
                try:
                    on_ready()
                except Exception as error:
                    print(f"Could not prepare the notes again: {type(error).__name__}")
        time.sleep(5)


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
