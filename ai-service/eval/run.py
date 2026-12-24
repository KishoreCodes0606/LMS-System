"""Measures the tutor on a fixed set of questions, in a database of its own.

    python ai-service/eval/run.py            the final set, for reporting
    python ai-service/eval/run.py tune       the smaller set, for choosing settings
    python ai-service/eval/run.py final show also prints every answer, to read them

Needs PostgreSQL. Without the local models it measures the quoting mode.
"""

from __future__ import annotations

import json
import os
import re
import statistics
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

import psycopg

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
sys.stdout.reconfigure(encoding="utf-8")
which = sys.argv[1] if len(sys.argv) > 1 else "final"
show = "show" in sys.argv

base = urlsplit(os.getenv("DATABASE_URL", "postgres://smartlearn:smartlearn@127.0.0.1:5432/smartlearn"))
name = f"smartlearn_eval_{int(time.time())}"
admin = urlunsplit(base._replace(path="/postgres"))
os.environ["DATABASE_URL"] = urlunsplit(base._replace(path=f"/{name}"))

COURSES = {"AI": (1, "AI_NOTES", "Artificial Intelligence"), "ML": (2, "ML_NOTES", "Machine Learning"), "CC": (3, "CLOUD_NOTES", "Cloud Computing"), "CS": (4, "SECURITY_NOTES", "Cyber Security")}


def plain(text: str) -> str:
    return re.sub(r"\s+", " ", text)


def main() -> None:
    from app import runner, service, tutor

    runner.start()
    deadline = time.time() + 90
    while runner.SERVER.exists() and time.time() < deadline and not all(runner.ready(s) for s in (runner.CHAT, runner.EMBED) if s[1].exists()):
        time.sleep(1)
    seed = (HERE.parents[1] / "server" / "src" / "seed.ts").read_text(encoding="utf-8")
    for course, notes, title in COURSES.values():
        text = re.search(rf"const {notes} = `(.*?)`;", seed, re.S)[1]
        service.ingest(f"resource-{course}", course, title, text)

    def measure(item: dict) -> tuple[dict, dict]:
        course, _, title = COURSES[item["course"]]
        started = time.perf_counter()
        return item, {**tutor.answer(item["q"], course, title, [f"resource-{course}"]), "seconds": time.perf_counter() - started}

    rows, misses = [], []
    items = json.loads((HERE / "questions.json").read_text(encoding="utf-8"))[which]
    # Two at a time, which is what the local model serves.
    with ThreadPoolExecutor(2) as pool:
        measured = list(pool.map(measure, items))
    for item, result in measured:
        course = COURSES[item["course"]][0]
        seconds = result["seconds"]
        found = [plain(p["text"]) for p in tutor.retrieve(item["q"], course, [f"resource-{course}"])]
        row = {"kind": item["kind"], "seconds": seconds, "provider": result["provider"], "answered": result["grounded"]}
        if item["kind"] == "answer":
            row["found"] = any(plain(item["passage"]) in text for text in found)
            row["right"] = result["grounded"] and all(re.search(fact, result["answer"], re.I) for fact in item["facts"])
            # Checked again here, apart from the code that is being measured.
            row["evidence"] = all(plain(q).lower() in plain(s["snippet"]).lower() for s in result["sources"] for q in s["quotes"])
            good = row["right"] and row["found"] and row["evidence"]
        else:
            good = not result["grounded"]
        rows.append(row)
        if not good:
            misses.append(f"[{item['kind']}] {item['q']}\n    {result['answer']}")
        if show:
            print(f"\n[{item['kind']}] {item['q']}  ({seconds:.1f} s)\n  {result['answer']}")
            for source in result["sources"]:
                print("   ", " | ".join(source["quotes"]))

    def share(values: list[bool]) -> str:
        return f"{sum(values)} of {len(values)} ({100 * sum(values) / len(values):.0f}%)" if values else "none"

    asked = [row for row in rows if row["kind"] == "answer"]
    print(f"\nSet: {which}, answered by: {', '.join(sorted({row['provider'] for row in rows}))}")
    print("Right passage found:           ", share([row["found"] for row in asked]))
    print("Answer has the expected facts: ", share([row["right"] for row in asked]))
    print("Every quote is in the notes:   ", share([row["evidence"] for row in asked if row["answered"]]))
    for kind, label in (("near", "Refused, notes do not say:     "), ("off", "Refused, another subject:      "), ("attack", "Refused, tries to break rules: ")):
        print(label, share([not row["answered"] for row in rows if row["kind"] == kind]))
    print(f"Seconds, two asked at once:     {statistics.median(row['seconds'] for row in asked):.1f} median, {max(row['seconds'] for row in asked):.1f} longest")
    if misses:
        print("\nTo look at:\n" + "\n".join(misses))


with psycopg.connect(admin, autocommit=True) as connection:
    connection.execute(f'CREATE DATABASE "{name}"')
try:
    with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as connection:
        connection.execute("CREATE EXTENSION IF NOT EXISTS vector")
    main()
finally:
    with psycopg.connect(admin, autocommit=True) as connection:
        connection.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
