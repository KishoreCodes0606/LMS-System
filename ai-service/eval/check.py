"""Measures the second check alone: does a sentence say what its quote says? Needs the local model."""

import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from app import runner, tutor  # noqa: E402

runner.start()
while runner.CHAT[1].exists() and not runner.ready(runner.CHAT):
    time.sleep(1)
pairs = json.loads((HERE / "pairs.json").read_text(encoding="utf-8"))
started = time.perf_counter()
said: list[bool] = []
# In groups of four, as in a real answer.
for start in range(0, len(pairs), 4):
    said += tutor.supported([{"quote": quote, "text": text} for quote, text, _ in pairs[start : start + 4]])
wrong = [pair for pair, verdict in zip(pairs, said) if pair[2] != verdict]
false_claims = [verdict for pair, verdict in zip(pairs, said) if not pair[2]]
true_claims = [verdict for pair, verdict in zip(pairs, said) if pair[2]]
print(f"Wrong sentences caught: {false_claims.count(False)} of {len(false_claims)}")
print(f"Right sentences kept:   {true_claims.count(True)} of {len(true_claims)}")
print(f"{(time.perf_counter() - started) / (len(pairs) / 4):.1f} s for four sentences")
for quote, text, right in wrong:
    print("Missed:" if not right else "Refused although right:", text, "|", quote)
