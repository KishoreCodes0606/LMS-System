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

from . import runner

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


LOCAL = "bge-small-en-v1.5"
# This model was trained with an instruction in front of questions, and none in front of passages.
QUERY_PREFIX = "Represent this sentence for searching relevant passages: "


def provider_name() -> str:
    if runner.ready(runner.EMBED):
        return LOCAL
    return EMBEDDING_MODEL if API_KEY else "offline-hash"


def _call(url: str, body: dict, headers: dict | None = None) -> list[list[float]]:
    response = httpx.post(f"{url}/embeddings", json=body, headers=headers, timeout=30.0)
    response.raise_for_status()
    rows = sorted(response.json()["data"], key=lambda item: item["index"])
    vectors = [row["embedding"] for row in rows]
    if len(vectors) != len(body["input"]) or any(len(vector) != DIMENSION for vector in vectors):
        raise ValueError("unexpected embedding size")
    return vectors


def embed(texts: list[str], private: bool = False) -> tuple[list[list[float]], str]:
    """Vectors and the name of the model that made them. Vectors of two models are never compared."""
    if runner.ready(runner.EMBED):
        try:
            vectors: list[list[float]] = []
            for start in range(0, len(texts), 16):
                # The model reads 512 tokens. Longer passages are cut for searching only.
                vectors += _call(f"{runner.url(runner.EMBED)}/v1", {"model": runner.EMBED[0], "input": [text[:1500] for text in texts[start : start + 16]]}, runner.headers())
            return vectors, LOCAL
        except Exception as error:
            print(f"Local search model failed: {type(error).__name__}")
    if API_KEY and not private:
        try:
            return (
                _call(BASE_URL, {"model": EMBEDDING_MODEL, "input": texts, "dimensions": DIMENSION}, {"Authorization": f"Bearer {API_KEY}"}),
                EMBEDDING_MODEL,
            )
        except Exception as error:
            print(f"Hosted search model failed: {type(error).__name__}")
    return [_hash_vector(tokenize(text)) for text in texts], "offline-hash"


def embed_query(question: str, private: bool = False) -> tuple[list[float], str]:
    if runner.ready(runner.EMBED):
        vectors, model = embed([QUERY_PREFIX + question], private)
        if model == LOCAL:
            return vectors[0], model
    vectors, model = embed([question], private)
    return vectors[0], model
