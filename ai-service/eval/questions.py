"""Writes questions for every heading of two demo notes and shows them, to be read by a person.

    python ai-service/eval/questions.py AI ML CC CS   the notes used while the rules were written
    python ai-service/eval/questions.py networks      a note used for reporting only
"""

import json
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
sys.stdout.reconfigure(encoding="utf-8")
from app import llm, questions, runner, service  # noqa: E402

NOTES = {"AI": "AI_NOTES", "ML": "ML_NOTES", "CC": "CLOUD_NOTES", "CS": "SECURITY_NOTES"}
runner.start()
while runner.CHAT[1].exists() and not runner.ready(runner.CHAT):
    time.sleep(1)
seed = (HERE.parents[1] / "server" / "src" / "seed.ts").read_text(encoding="utf-8")
jobs = []
for name in sys.argv[1:] or ["networks"]:
    file = HERE / "notes" / f"{name}.txt"
    text = file.read_text(encoding="utf-8") if file.exists() else re.search(rf"const {NOTES[name]} = `(.*?)`;", seed, re.S)[1]
    for chunk in service.chunk_text(text):
        heading = re.match(r"\d+\.\s+(.+)", chunk)
        if heading:
            jobs.append((name, heading[1].strip(), chunk))


def work(job):
    name, topic, chunk = job
    started = time.perf_counter()
    return job, questions.draft([{"text": chunk, "title": name, "document_id": name}], topic, 3, []), time.perf_counter() - started


total = dropped = asked = 0
with ThreadPoolExecutor(2) as pool:
    for (name, topic, _), result, seconds in pool.map(work, jobs):
        print(f"\n## {name}: {topic}  ({seconds:.0f} s, {result['dropped']} thrown away)")
        asked += 3
        total += len(result["questions"])
        dropped += result["dropped"]
        for item in result["questions"]:
            print(f"- {item['question']}\n    + {item['answer']}\n" + "\n".join(f"    - {option}" for option in item["options"][:-1]) + f"\n    note: {item['quote']}")
print(f"\n{total} of {asked} wanted questions, {dropped} thrown away")
