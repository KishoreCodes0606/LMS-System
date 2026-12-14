"""RAG scope and grounding tests (T8, T9).

The tests use a temporary PostgreSQL database, so the demo chunk table is not
touched. The pgvector extension is inherited from template1 (see
scripts/setup-postgres.ps1).

Run from the project root:
    python -m unittest discover -s ai-service/tests -v
"""

from __future__ import annotations

import os
import sys
import time
import unittest
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

import psycopg

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

BASE_URL = os.getenv(
    "DATABASE_URL", "postgres://smartlearn:smartlearn@127.0.0.1:5432/smartlearn"
)
_parts = urlsplit(BASE_URL)
_test_name = f"smartlearn_ai_test_{int(time.time() * 1000)}"
_admin_url = urlunsplit(_parts._replace(path="/postgres"))
_test_url = urlunsplit(_parts._replace(path=f"/{_test_name}"))

with psycopg.connect(_admin_url, autocommit=True) as _conn:
    _conn.execute(f'CREATE DATABASE "{_test_name}"')

# The new database does not inherit pgvector from template1 on every machine, so
# enable it here. Without this the ai_chunks table cannot be created.
with psycopg.connect(_test_url, autocommit=True) as _conn:
    _conn.execute('CREATE EXTENSION IF NOT EXISTS vector')


def _drop_test_database() -> None:
    with psycopg.connect(_admin_url, autocommit=True) as conn:
        conn.execute(f'DROP DATABASE IF EXISTS "{_test_name}" WITH (FORCE)')


unittest.addModuleCleanup(_drop_test_database)
os.environ["DATABASE_URL"] = _test_url

from fastapi.testclient import TestClient  # noqa: E402

from app import store  # noqa: E402
from app.main import SERVICE_KEY, app  # noqa: E402

store.init_db()
client = TestClient(app)
HEADERS = {"x-ai-key": SERVICE_KEY}

COURSE_ONE_TEXT = (
    "Artificial intelligence is the study of systems that reason and learn. "
    "A neural network learns weights from labelled training examples. "
    "Gradient descent updates each weight in the direction that lowers the loss. "
    "Self-attention lets each token look at every other token in the sequence. "
    "Attention weights show which earlier tokens a model uses at each step. "
    "Overfitting means a model memorises training data and generalises poorly. "
    "Regularisation and early stopping reduce overfitting in practice. "
) * 3

COURSE_TWO_TEXT = (
    "Cloud computing rents computing resources from a provider over a network. "
    "A virtual machine runs its own operating system on shared hardware. "
    "Horizontal scaling adds more machines instead of a larger machine. "
    "Object storage keeps files in buckets with high durability. "
    "A content delivery network caches static files near the user. "
    "Cloud billing charges for measured compute, storage and network use. "
) * 3


class RetrievalTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        first = client.post(
            "/ingest",
            headers=HEADERS,
            json={
                "document_id": "resource-1",
                "course_id": 1,
                "title": "AI notes",
                "text": COURSE_ONE_TEXT,
            },
        )
        second = client.post(
            "/ingest",
            headers=HEADERS,
            json={
                "document_id": "resource-2",
                "course_id": 2,
                "title": "Cloud notes",
                "text": COURSE_TWO_TEXT,
            },
        )
        assert first.status_code == 200, first.text
        assert second.status_code == 200, second.text

    def ask(self, question: str, allowed: list[str], course_id: int = 1) -> dict:
        response = client.post(
            "/tutor/ask",
            headers=HEADERS,
            json={
                "question": question,
                "course_id": course_id,
                "course_title": "CS701 — Artificial Intelligence",
                "allowed_document_ids": allowed,
            },
        )
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_only_permitted_documents_are_used(self) -> None:
        result = self.ask("How does a neural network learn weights?", ["resource-1"])
        self.assertTrue(result["grounded"])
        self.assertTrue(result["sources"])
        self.assertTrue(all(source["document_id"] == "resource-1" for source in result["sources"]))

    def test_a_document_from_another_course_is_not_used(self) -> None:
        result = self.ask("How does a neural network learn weights?", ["resource-2"])
        self.assertFalse(result["grounded"])
        self.assertEqual(result["sources"], [])

    def test_empty_permission_list_returns_no_answer(self) -> None:
        result = self.ask("How does a neural network learn weights?", [])
        self.assertFalse(result["grounded"])
        self.assertEqual(result["sources"], [])

    def test_unrelated_question_is_not_answered_from_material(self) -> None:
        result = self.ask("What is the capital city of France?", ["resource-1"])
        self.assertFalse(result["grounded"])
        self.assertEqual(result["sources"], [])

    def test_grounded_answer_carries_source_references(self) -> None:
        result = self.ask("What does self-attention do?", ["resource-1"])
        self.assertTrue(result["grounded"])
        self.assertIn("[1]", result["answer"])
        self.assertGreater(result["sources"][0]["score"], 0)


if __name__ == "__main__":
    unittest.main()
