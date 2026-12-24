"""Downloads the model files for Docker, once. Each is checked against its published SHA-256 before it is used.

On Windows without Docker, `npm run ai:models` does the same and also fetches the program that runs them.
"""

from __future__ import annotations

import hashlib
import sys

import httpx

from .runner import EMBED, MODELS

FILES = [
    (EMBED[1].name, "https://huggingface.co/ggml-org/bge-small-en-v1.5-Q8_0-GGUF/resolve/main/bge-small-en-v1.5-q8_0.gguf", "f046db1dc724cf4f6f0a0c5917e922823b73eb1d27b8f9a9c2797f7866974804"),
    # Always this name, so that another model chosen in LOCAL_CHAT_MODEL is never overwritten.
    ("Qwen3.5-4B-Q4_K_M.gguf", "https://huggingface.co/ggml-org/Qwen3.5-4B-GGUF/resolve/main/Qwen3.5-4B-Q4_K_M.gguf", "217002fa8008ef4fc6d548353a3aebef055a96e6ff8e0e2c0953ef8254a89c14"),
]


def checksum(path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as file:
        while block := file.read(1 << 22):
            digest.update(block)
    return digest.hexdigest()


def main() -> int:
    MODELS.mkdir(parents=True, exist_ok=True)
    for name, address, expected in FILES:
        path, part = MODELS / name, MODELS / f"{name}.part"
        if path.exists() and checksum(path) == expected:
            print(f"Already here: {name}")
            continue
        print(f"Downloading {name}", flush=True)
        have = part.stat().st_size if part.exists() else 0
        with httpx.stream("GET", address, headers={"Range": f"bytes={have}-"} if have else {}, follow_redirects=True, timeout=60) as reply:
            reply.raise_for_status()
            # A server that ignores the range sends everything again.
            with open(part, "ab" if reply.status_code == 206 else "wb") as file:
                for block in reply.iter_bytes(1 << 20):
                    file.write(block)
        if checksum(part) != expected:
            part.unlink()
            print(f"{name} does not match its published checksum, so it was deleted.", file=sys.stderr)
            return 1
        part.replace(path)
    print("The models are ready.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
