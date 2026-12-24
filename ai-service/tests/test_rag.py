"""RAG scope and grounding tests (T8, T9).

The tests use a temporary PostgreSQL database, so the demo chunk table is not
touched. The pgvector extension is inherited from template1 (see
scripts/setup-postgres.ps1).

Run from the project root:
    python -m unittest discover -s ai-service/tests -v
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
import unittest
from unittest import mock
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
# The rules are tested here without a model. ai-service/eval measures the model itself.
os.environ["LOCAL_AI"] = "off"
os.environ.pop("OPENAI_API_KEY", None)

from fastapi.testclient import TestClient  # noqa: E402

from app import embeddings, feedback, llm, questions, runner, service, store, summary, tutor  # noqa: E402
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


class EvidenceTests(unittest.TestCase):
    """What a student sees when the model answers well, badly or not at all."""

    NOTE = "RAG pairs a retriever with a generator.\nIt reduces unsupported claims but\ndoes not remove them."

    @classmethod
    def setUpClass(cls) -> None:
        store.replace_document("resource-9", 9, "RAG notes", [cls.NOTE], *embeddings.embed([cls.NOTE]))

    def ask(self, reply, question: str = "Does RAG reduce unsupported claims?", previous=None, verdicts=(True,) * 6) -> dict:
        checks = {"checks": [{"pair": n + 1, "difference": "none", "supported": fine} for n, fine in enumerate(verdicts)]}
        with mock.patch.object(llm, "tutor_json", side_effect=[reply, (checks, "local")]) as call:
            result = tutor.answer(question, 9, "AI", ["resource-9"], previous)
        self.call = call
        return result

    def test_a_sentence_without_a_real_quote_is_dropped(self) -> None:
        points = [
            {"source": 1, "quote": "reduces unsupported claims but does not remove them", "text": "It makes fewer false claims, not zero."},
            {"source": 1, "quote": "RAG was invented in 1998 by a student", "text": "RAG dates from 1998."},
            {"source": 1, "quote": "RAG", "text": "One word proves nothing at all."},
        ]
        result = self.ask(({"covered": True, "points": points}, "local"))
        self.assertEqual(result["answer"], "It makes fewer false claims, not zero. [1]")
        self.assertEqual(result["provider"], "local")
        # The quote is given back as it stands in the note, also across a line break.
        self.assertEqual(result["sources"][0]["quotes"], ["reduces unsupported claims but does not remove them"])

    def test_a_wrong_passage_number_is_corrected_and_model_markers_are_removed(self) -> None:
        point = {"source": 7, "quote": "pairs a retriever with a generator", "text": "It joins search and writing [7]."}
        result = self.ask(({"covered": True, "points": [point]}, "local"))
        self.assertEqual(result["answer"], "It joins search and writing. [1]")

    def test_a_sentence_that_says_more_than_its_quote_is_not_shown(self) -> None:
        points = [
            {"source": 1, "quote": "reduces unsupported claims but does not remove them", "text": "RAG removes every false claim."},
            {"source": 1, "quote": "pairs a retriever with a generator", "text": "The retriever is always right."},
        ]
        result = self.ask(({"covered": True, "points": points}, "local"), verdicts=(False, False))
        # The answer itself becomes the words of the note. The extra sentence goes.
        self.assertEqual(result["answer"], "Reduces unsupported claims but does not remove them. [1]")
        # No verdict counts as no.
        self.assertNotIn("always right", self.ask(({"covered": True, "points": points}, "local"), verdicts=())["answer"])

    def test_the_model_may_refuse(self) -> None:
        result = self.ask(({"covered": False, "points": []}, "local"))
        self.assertFalse(result["grounded"])
        self.assertEqual(result["sources"], [])

    def test_invented_evidence_or_no_model_gives_quotes_instead(self) -> None:
        invented = {"covered": True, "points": [{"source": 1, "quote": "nothing like this is written there", "text": "A made up claim."}]}
        for reply in ((invented, "local"), None):
            result = self.ask(reply)
            self.assertEqual(result["provider"], "quotes")
            self.assertNotIn("made up", result["answer"])
            self.assertIn("unsupported claims", result["answer"])

    def test_a_short_follow_up_uses_the_question_before_it(self) -> None:
        self.assertFalse(self.ask(({"covered": True, "points": []}, "local"), "Why is that?")["grounded"])
        previous = {"question": "Does RAG reduce unsupported claims?", "answer": "Yes."}
        self.ask(({"covered": False, "points": []}, "local"), "Why is that?", previous)
        self.assertIn("Does RAG reduce", self.call.call_args.args[1])

    def test_vectors_of_two_models_are_never_compared(self) -> None:
        vector, _ = embeddings.embed_query("Does RAG reduce unsupported claims?")
        self.assertEqual(store.search_hybrid(9, ["resource-9"], vector, "another-model", ["rag"]), [])
        with mock.patch.object(embeddings, "provider_name", return_value="new"), mock.patch.object(
            embeddings, "embed", side_effect=lambda texts: ([[1.0] + [0.0] * 383 for _ in texts], "new")
        ):
            self.assertGreater(service.refresh_index(), 0)
        self.assertEqual(store.indexed_by_another("new"), [])

    @classmethod
    def tearDownClass(cls) -> None:
        store.delete_document("resource-9")


class QuestionTests(unittest.TestCase):
    """Which drafted questions reach a teacher."""

    NOTE = "4. Scaling\nVertical scaling adds resources to one machine. Horizontal scaling adds more machines. Load balancers spread traffic."
    GOOD = {
        "source": 1,
        "quote": "Horizontal scaling adds more machines",
        "question": "A shop adds three servers before a sale. Which scaling is this?",
        "answer": "Horizontal scaling",
        "wrong": ["Vertical scaling", "Load balancing", "Resource pooling"],
    }

    def draft(self, items, right=None, fine=True, known=()):
        """The model writes `items`, then finds the intended option (or `right`), then judges the claim."""

        def reply(system, user, schema, **_):
            if system is questions.SYSTEM:
                self.asked = user
                return {"questions": items}, "local"
            numbers = range(1, 9)
            if system is questions.SOLVE_SYSTEM:
                found = []
                for number, block in enumerate(user.split("Question ")[1:], 1):
                    letter = next(line[0] for line in block.splitlines() if line[1:] == f". {items[0]['answer']}")
                    found.append({"number": number, "right": [letter] if right is None else right})
                return {"results": found}, "local"
            return {"checks": [{"pair": n, "difference": "", "supported": fine} for n in numbers]}, "local"

        with mock.patch.object(llm, "tutor_json", side_effect=reply):
            return questions.draft([{"text": self.NOTE, "document_id": "resource-1", "title": "Notes"}], "Scaling", 1, list(known))

    def test_a_good_question_comes_with_its_whole_sentence(self) -> None:
        result = self.draft([self.GOOD])
        self.assertEqual(len(result["questions"]), 1)
        item = result["questions"][0]
        self.assertEqual(item["explanation"], "Horizontal scaling adds more machines.")
        self.assertIn(item["answer"], item["options"])
        self.assertNotIn("evidence", item)

    def test_a_question_with_two_right_options_or_none_is_thrown_away(self) -> None:
        for right in (["A", "B"], []):
            self.assertEqual(self.draft([self.GOOD], right=right)["questions"], [])

    def test_an_answer_that_adds_to_the_note_is_thrown_away(self) -> None:
        self.assertEqual(self.draft([self.GOOD], fine=False)["questions"], [])

    def test_code_refuses_what_is_plainly_wrong(self) -> None:
        bad = [
            {"quote": "Diagonal scaling is the best of all"},
            {"wrong": ["Vertical scaling", "vertical scaling.", "Resource pooling"]},
            {"wrong": ["Vertical scaling", "All of the above", "Resource pooling"]},
            {"question": "According to the passage, which scaling adds machines?"},
            {"question": "Is horizontal scaling the one that adds more machines?"},
        ]
        for change in bad:
            self.assertEqual(self.draft([{**self.GOOD, **change}])["questions"], [], change)

    def test_known_questions_are_named_and_not_repeated(self) -> None:
        known = ["A shop adds three servers before a sale. Which scaling is it?"]
        self.assertEqual(self.draft([self.GOOD], known=known)["questions"], [])
        self.assertIn(known[0], self.asked)


class FeedbackTests(unittest.TestCase):
    """Which comments on student work reach the teacher, and that the work stays on this computer."""

    NOTES = [{"title": "Notes", "text": "2. Scaling\nVertical scaling adds resources to one machine. Horizontal scaling adds more machines. Load balancers spread traffic."}]
    WORK = "Vertical scaling buys more machines. A load balancer shares the traffic. I liked this topic very much."

    def suggest(self, listed, relation="contradicts", possible=False, gap=(True, False)):
        def reply(system, user, schema, private=False, **_):
            self.assertTrue(private, "student work must never be offered to a hosted model")
            if system is feedback.SYSTEM:
                return {"right": [], "wrong": [], "missing": [], **listed}, "local"
            if system is feedback.JUDGE_SYSTEM:
                return {"why": "", "relation": relation}, "local"
            if system is feedback.TOGETHER_SYSTEM:
                return {"claim": "", "possible": possible}, "local"
            return {"subject": "", "needed": gap[0], "said": gap[1]}, "local"

        with mock.patch.object(llm, "tutor_json", side_effect=reply):
            return feedback.suggest("Compare vertical and horizontal scaling.", self.WORK, self.NOTES)["points"]

    WRONG = {"wrong": [{"student": 1, "note": 1, "comment": "Vertical scaling adds resources to one machine, not more machines."}]}

    def test_a_correction_needs_two_opinions(self) -> None:
        point = self.suggest(self.WRONG)[0]
        self.assertEqual((point["kind"], point["work"], point["note"]), ("wrong", "Vertical scaling buys more machines.", "Vertical scaling adds resources to one machine."))
        self.assertEqual(self.suggest(self.WRONG, possible=True), [])
        self.assertEqual(self.suggest(self.WRONG, relation="other"), [])

    def test_numbers_that_do_not_exist_and_talk_of_marks_are_ignored(self) -> None:
        for change in ({"student": 9}, {"note": 0}, {"comment": "This deserves full marks, well done."}, {"comment": "You lose 2 marks here."}):
            self.assertEqual(self.suggest({"wrong": [{**self.WRONG["wrong"][0], **change}]}), [], change)

    def test_only_what_the_task_asks_for_can_be_missing(self) -> None:
        listed = {"missing": [{"note": 2, "comment": "You should also explain horizontal scaling."}]}
        self.assertEqual(self.suggest(listed)[0]["kind"], "missing")
        self.assertEqual(self.suggest(listed, gap=(False, False)), [])
        self.assertEqual(self.suggest(listed, gap=(True, True)), [])

    def test_private_text_is_never_sent_to_a_hosted_model(self) -> None:
        with mock.patch.object(llm, "API_KEY", "key"), mock.patch.object(embeddings, "API_KEY", "key"), mock.patch("httpx.post") as post:
            self.assertIsNone(llm.tutor_json("system", self.WORK, {}, private=True))
            self.assertEqual(embeddings.embed([self.WORK], private=True)[1], "offline-hash")
            post.assert_not_called()

    def test_without_the_local_model_there_are_no_suggestions(self) -> None:
        body = {"task": "Explain.", "work": self.WORK, "course_id": 1, "allowed_document_ids": ["resource-1"]}
        response = client.post("/feedback/suggest", headers=HEADERS, json=body)
        self.assertEqual(response.json(), {"points": [], "available": False})


class SummaryTests(unittest.TestCase):
    NOTE = (
        "Networks: Unit 1: Transport\n\n1. TCP and UDP\nTCP resends lost segments. UDP does not resend them.\nIt is faster.\n\n"
        "2. DNS\nDNS translates names into IP addresses. Answers are cached for a time.\n\n"
        "A paragraph that runs on over the end of the line without any\nheading above it. It has a second sentence."
    )

    def run_model(self, replies: list[dict], supported: bool = True) -> dict:
        answers = iter(replies)
        with mock.patch.object(llm, "tutor_provider", return_value="local"), \
                mock.patch.object(llm, "tutor_json", side_effect=lambda *a, **k: next(answers)), \
                mock.patch.object(tutor, "supported", return_value=[supported]), \
                mock.patch.object(summary, "ThreadPoolExecutor", _InOrder):
            return summary.summarise(self.NOTE)

    def test_headings_are_found_and_wrapped_lines_are_not_headings(self) -> None:
        parts = summary.sections(self.NOTE)
        self.assertEqual([part["heading"] for part in parts], ["TCP and UDP", "DNS"])
        self.assertIn("A paragraph that runs on over the end of the line without any heading above it.", parts[1]["rows"])

    def test_every_section_gets_a_part_with_its_source(self) -> None:
        said = lambda text: ({"text": text, "notes": [1, 99]}, "local")  # noqa: E731
        result = self.run_model([said("Only TCP sends lost data again (N1)."), said("DNS turns names into addresses.")])
        self.assertEqual([point["text"] for point in result["points"]], ["Only TCP sends lost data again.", "DNS turns names into addresses."])
        self.assertEqual(result["points"][0]["quote"], "TCP resends lost segments.")
        self.assertEqual(result["provider"], "local")

    def test_a_part_that_says_more_than_the_note_becomes_a_quote(self) -> None:
        said = ({"text": "TCP was invented in 1974 by two people.", "notes": [1]}, "local")
        result = self.run_model([said, said], supported=False)
        self.assertFalse(any(point["own_words"] or "1974" in point["text"] for point in result["points"]))

    def test_without_a_model_the_whole_summary_is_quotes(self) -> None:
        result = summary.summarise(self.NOTE)
        self.assertEqual(result["provider"], "quotes")
        for point in result["points"]:
            self.assertEqual(point["text"], point["quote"])
        self.assertEqual(self.run_model([({"text": "Only TCP sends lost data again.", "notes": [1]}, "local"), None])["provider"], "quotes")

    def test_a_long_note_says_how_much_was_read(self) -> None:
        text = "\n\n".join(f"{at}. Topic {at}\nThis is one full sentence here." for at in range(1, 21))
        result = summary.summarise(text)
        self.assertEqual((result["sections"], result["read"]), (20, summary.SECTIONS))


class ModelElsewhereTests(unittest.TestCase):
    """In Docker the models run in containers of their own."""

    def test_nobody_waits_for_a_model_that_is_not_there(self) -> None:
        there = {name: f"http://{name}:8080" for name in runner.ELSEWHERE}
        with mock.patch.object(runner, "ELSEWHERE", there), mock.patch.object(runner, "ENABLED", True), \
                mock.patch.object(runner.httpx, "get", side_effect=AssertionError("asked while somebody waits")):
            self.assertEqual(runner.url(runner.CHAT), "http://smartlearn-chat:8080")
            for state, answer in (("off", False), ("loading", False), ("ready", True)):
                with mock.patch.dict(runner._seen, {runner.CHAT[0]: state}):
                    self.assertEqual(runner.ready(runner.CHAT), answer)
                    self.assertEqual(runner.loading(), state == "loading")


class _InOrder:
    """Stands in for the two threads, so the answers of the test come in a fixed order."""

    def __init__(self, _count: int) -> None: ...

    def __enter__(self) -> "_InOrder":
        return self

    def __exit__(self, *_error: object) -> None: ...

    def map(self, work, rows):
        return map(work, rows)


class Settings(unittest.TestCase):
    def arguments(self, **settings):
        """The arguments of the language model in a fresh process with these settings."""
        code = "import json; from app import runner; print(json.dumps([runner.SEATS, runner.ARGS['smartlearn-chat'] + runner.graphics_card()]))"
        done = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True,
                              cwd=Path(__file__).resolve().parents[1], env={**os.environ, **settings})
        return json.loads(done.stdout)

    def test_processor_only(self):
        seats, arguments = self.arguments(LOCAL_DEVICE="cpu", LOCAL_SEATS="1", LOCAL_CONTEXT="6144", LOCAL_THREADS="8", LOCAL_GPU_LAYERS="99")
        given = dict(zip(arguments, arguments[1:]))
        self.assertEqual(seats, 1)
        self.assertEqual([given[name] for name in ("--parallel", "--ctx-size", "--threads", "--n-gpu-layers", "--device")], ["1", "6144", "8", "0", "none"])


if __name__ == "__main__":
    unittest.main()
