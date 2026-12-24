"""Measures the suggested comments on invented answers with planted errors. Needs the local model.

    python ai-service/eval/feedback.py tune      while the rules are written
    python ai-service/eval/feedback.py final     for reporting
    python ai-service/eval/feedback.py quiz      short written answers of a quiz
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
from app import embeddings, feedback, runner, service  # noqa: E402

which = sys.argv[1] if len(sys.argv) > 1 else "final"
NOTES = {"AI": "AI_NOTES", "ML": "ML_NOTES", "CC": "CLOUD_NOTES", "CS": "SECURITY_NOTES"}
runner.start()
while runner.CHAT[1].exists() and not (runner.ready(runner.CHAT) and runner.ready(runner.EMBED)):
    time.sleep(1)
seed = (HERE.parents[1] / "server" / "src" / "seed.ts").read_text(encoding="utf-8")


def work(case):
    file = HERE / "notes" / f"{case['notes']}.txt"
    chunks = service.chunk_text(file.read_text(encoding="utf-8") if file.exists() else re.search(rf"const {NOTES[case['notes']]} = `(.*?)`;", seed, re.S)[1])
    query, _ = embeddings.embed_query(case["task"])
    vectors, _ = embeddings.embed(chunks)
    near = sorted(zip(vectors, chunks), key=lambda pair: -sum(a * b for a, b in zip(query, pair[0])))[:4]
    started = time.perf_counter()
    result = feedback.suggest(case["task"], case["work"], [{"text": chunk, "title": case["notes"]} for _, chunk in near])
    return case, result, time.perf_counter() - started


found = planted = accused = gaps = wanted = extra = 0
with ThreadPoolExecutor(2) as pool:
    for case, result, seconds in pool.map(work, json.loads((HERE / "feedback.json").read_text(encoding="utf-8"))[which]):
        print(f"\n## {case['task']}  ({seconds:.0f} s)\n{case['work']}")
        points = result["points"]
        for point in points:
            print(f"  [{point['kind']}] {point['comment']}\n      work: {point['work']}\n      note: {point['note']}")
        wrong = [point for point in points if point["kind"] == "wrong"]
        hits = [text for text in case["wrong"] if any(text in point["work"] for point in wrong)]
        planted += len(case["wrong"])
        found += len(hits)
        accused += sum(not any(text in point["work"] for text in case["wrong"]) for point in wrong)
        wanted += len(case["gap"])
        extra += sum(point["kind"] == "missing" and not any(re.search(gap, point["comment"] + point["note"], re.I) for gap in case["gap"]) for point in points)
        gaps += sum(any(point["kind"] == "missing" and re.search(gap, point["comment"] + point["note"], re.I) for point in points) for gap in case["gap"])
print(f"\nPlanted errors found:      {found} of {planted}\nRight sentences called wrong: {accused}\nLeft-out topics named:     {gaps} of {wanted}\nOther things named as missing: {extra} (read them: some may be fair)")
