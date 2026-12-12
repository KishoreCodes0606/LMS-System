"""Embedding provider with an offline fallback.

When OPENAI_API_KEY is set, the service calls an OpenAI-compatible embeddings
endpoint. Without a key it uses a deterministic hashed n-gram embedding, so the RAG
pipeline still runs offline for demos and tests.
"""

from __future__ import annotations

import hashlib
import math
import os
import re

import httpx

DIMENSION = 384
API_KEY = os.getenv("OPENAI_API_KEY", "").strip()
BASE_URL = os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1").rstrip("/")
EMBEDDING_MODEL = os.getenv("EMBEDDING_MODEL", "text-embedding-3-small")

STOPWORDS = {
    "the", "a", "an", "and", "or", "of", "to", "in", "is", "are", "was", "were", "for",
    "on", "with", "as", "by", "that", "this", "it", "be", "from", "at", "which", "can",
    "how", "what", "why", "when", "who", "does", "do", "into", "than", "then", "their",
    "there", "these", "those", "but", "not", "you", "your", "we", "our", "may", "also",
}


def tokenize(text: str) -> list[str]:
    words = re.findall(r"[a-zA-Z0-9]+", text.lower())
    return [w for w in words if len(w) > 1 and w not in STOPWORDS]


def _hash_vector(tokens: list[str]) -> list[float]:
    vector = [0.0] * DIMENSION
    for token in tokens:
        digest = hashlib.sha256(token.encode("utf-8")).digest()
        index = int.from_bytes(digest[:4], "little") % DIMENSION
        sign = 1.0 if digest[4] % 2 == 0 else -1.0
        vector[index] += sign * (1.0 + math.log(1 + len(token)))
        # Word bigram feature adds a little word-order sensitivity.
    for first, second in zip(tokens, tokens[1:]):
        digest = hashlib.sha256(f"{first}_{second}".encode("utf-8")).digest()
        index = int.from_bytes(digest[:4], "little") % DIMENSION
        vector[index] += 0.5 if digest[4] % 2 == 0 else -0.5
    return vector


def provider_name() -> str:
    return "openai" if API_KEY else "offline-hash"


def embed(texts: list[str]) -> list[list[float]]:
    if API_KEY:
        try:
            response = httpx.post(
                f"{BASE_URL}/embeddings",
                headers={"Authorization": f"Bearer {API_KEY}"},
                json={
                    "model": EMBEDDING_MODEL,
                    "input": texts,
                    # Keep one fixed dimension so ai_chunks.embedding can be vector(384).
                    "dimensions": DIMENSION,
                },
                timeout=30.0,
            )
            response.raise_for_status()
            data = response.json()["data"]
            vectors = [item["embedding"] for item in data]
            if all(len(vector) == DIMENSION for vector in vectors):
                return vectors
        except Exception:  # fall back to the deterministic local embedding
            pass
    return [_hash_vector(tokenize(text)) for text in texts]
