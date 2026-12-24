"""Writes the summaries of the demo notes and of the unseen note, to be read by hand. Needs the local model."""

import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
sys.stdout.reconfigure(encoding="utf-8")
from app import runner, summary  # noqa: E402

runner.start()
while runner.CHAT[1].exists() and not runner.ready(runner.CHAT):
    time.sleep(1)
seed = (HERE.parents[1] / "server" / "src" / "seed.ts").read_text(encoding="utf-8")
notes = {name: re.search(rf"const {name} = `(.*?)`;", seed, re.S)[1] for name in ("AI_NOTES", "ML_NOTES", "CLOUD_NOTES", "SECURITY_NOTES")}
notes |= {file.stem: file.read_text(encoding="utf-8") for file in (HERE / "notes").glob("*.txt")}
if len(sys.argv) > 1:
    notes = {name: notes[name] for name in sys.argv[1:]}


def work(name):
    started = time.perf_counter()
    return name, summary.summarise(notes[name]), time.perf_counter() - started


with ThreadPoolExecutor(2) as pool:
    for name, result, seconds in pool.map(work, notes):
        own = sum(point["own_words"] for point in result["points"])
        print(f"\n## {name} ({seconds:.0f} s, {result['provider']}, {own} of {len(result['points'])} in other words)")
        for point in result["points"]:
            print(f"- [{point['heading']}] {point['text']}" + ("" if point["own_words"] else "   (words of the note)"))
