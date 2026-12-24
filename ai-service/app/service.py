"""RAG, summarisation, quiz drafting and learning-insight helpers."""

from __future__ import annotations

import re
from typing import Any

from . import embeddings, llm, store

CHUNK_SIZE = 900
CHUNK_OVERLAP = 150
HEADING = re.compile(r"^(\d{1,2}(\.\d{1,2})*[.)]?\s+[A-Z]|#{1,4}\s|(unit|module|chapter)\s+\w+)", re.IGNORECASE)


def chunk_text(text: str, size: int = CHUNK_SIZE, overlap: int = CHUNK_OVERLAP) -> list[str]:
    clean = re.sub(r"\r\n", "\n", text).strip()
    clean = re.sub(r"[ \t]+", " ", clean)
    clean = re.sub(r"\n{3,}", "\n\n", clean)
    if not clean:
        return []
    paragraphs = [p.strip() for p in clean.split("\n\n") if p.strip()]
    chunks: list[str] = []
    current = ""
    for paragraph in paragraphs:
        # A new heading starts a new passage, so that each passage is about one thing.
        fresh = bool(HEADING.match(paragraph)) and len(current) > 120
        if not fresh and len(current) + len(paragraph) + 2 <= size:
            current = f"{current}\n\n{paragraph}".strip()
            continue
        if current:
            chunks.append(current)
        if len(paragraph) <= size:
            current = paragraph
            continue
        start = 0
        while start < len(paragraph):
            end = min(start + size, len(paragraph))
            chunks.append(paragraph[start:end])
            start = end - overlap
            if start <= 0 or end == len(paragraph):
                break
        current = ""
    if current:
        chunks.append(current)
    return [c for c in chunks if len(c) > 40]


def ingest(document_id: str, course_id: int, title: str, text: str) -> int:
    chunks = chunk_text(text)
    if not chunks:
        raise ValueError("No readable text to index")
    vectors, model = embeddings.embed([f"{title}\n{chunk}" for chunk in chunks])
    return store.replace_document(document_id, course_id, title, chunks, vectors, model)


def refresh_index() -> int:
    """Give passages that another model indexed the vectors of the present one."""
    model = embeddings.provider_name()
    rows = store.indexed_by_another(model)
    for start in range(0, len(rows), 32):
        part = rows[start : start + 32]
        vectors, made_by = embeddings.embed([f"{row['title']}\n{row['text']}" for row in part])
        if made_by != model:
            break
        store.set_vectors([row["id"] for row in part], vectors, model)
    if rows:
        print(f"Search index prepared again for {len(rows)} passages with {model}")
    return len(rows)


def _sentences(text: str) -> list[str]:
    parts = re.split(r"(?<=[.!?])\s+", text.replace("\n", " "))
    return [p.strip() for p in parts if len(p.strip()) > 30]


def summarise(text: str) -> dict[str, Any]:
    prompt = (
        "Summarise the following study material for a student. Give 5 to 7 short bullet "
        "points, then one 'Key terms' line. Use only the supplied text.\n\n" + text[:12000]
    )
    result = llm.complete(prompt, max_tokens=500)
    if result:
        return {"summary": result, "provider": llm.provider_name()}

    sentences = _sentences(text)
    # Rank sentences by term frequency against the document vocabulary.
    doc_terms = embeddings.tokenize(text)
    frequency: dict[str, int] = {}
    for term in doc_terms:
        frequency[term] = frequency.get(term, 0) + 1
    ranked = sorted(
        sentences,
        key=lambda s: sum(frequency.get(t, 0) for t in set(embeddings.tokenize(s)))
        / (len(embeddings.tokenize(s)) or 1),
        reverse=True,
    )
    bullets = [f"- {s}" for s in ranked[:6]]
    key_terms = [word for word, _ in sorted(frequency.items(), key=lambda kv: kv[1], reverse=True)[:8]]
    summary = "\n".join(bullets) + f"\n\nKey terms: {', '.join(key_terms)}"
    return {"summary": summary, "provider": "offline-extractive"}


def draft_quiz(text: str, count: int = 5) -> dict[str, Any]:
    prompt = (
        f"Create {count} multiple-choice questions from the study material below. "
        "Return a JSON array. Each item: {\"question\": str, \"options\": [4 strings], "
        "\"answer\": str (must exactly match one option), \"explanation\": str}. "
        "Test understanding, not trivia.\n\n" + text[:12000]
    )
    parsed = llm.complete_json(
        prompt,
        system="You write quiz drafts for a teacher to review. Return only valid JSON.",
    )
    if isinstance(parsed, list) and parsed:
        cleaned = []
        for item in parsed:
            if not isinstance(item, dict):
                continue
            options = [str(o) for o in item.get("options", [])][:4]
            answer = str(item.get("answer", ""))
            if len(options) >= 2 and answer in options:
                cleaned.append(
                    {
                        "question": str(item.get("question", "")),
                        "options": options,
                        "answer": answer,
                        "explanation": str(item.get("explanation", "")),
                    }
                )
        if cleaned:
            return {"questions": cleaned[:count], "provider": llm.provider_name()}

    return {"questions": _offline_quiz(text, count), "provider": "offline-extractive"}


def _offline_quiz(text: str, count: int) -> list[dict[str, Any]]:
    # Skip headings, titles and table-like lines; use full explanatory sentences only.
    sentences = [
        s
        for s in _sentences(text)
        if 80 < len(s) < 240
        and len(s.split()) >= 10
        and "—" not in s[:40]
        and not re.match(r"^\d+\.", s)
        and s.count(":") <= 1
    ]
    frequency: dict[str, int] = {}
    for term in embeddings.tokenize(text):
        if len(term) > 3:
            frequency[term] = frequency.get(term, 0) + 1
    doc_terms = sorted(frequency, key=lambda term: frequency[term], reverse=True)
    questions: list[dict[str, Any]] = []
    used_terms: set[str] = set()
    for sentence in sentences:
        if len(questions) >= count:
            break
        candidates = [
            t for t in embeddings.tokenize(sentence) if len(t) > 4 and frequency.get(t, 0) >= 2 and t not in used_terms
        ]
        if not candidates:
            continue
        key = max(candidates, key=lambda term: frequency.get(term, 0))
        blanked = re.sub(rf"\b{re.escape(key)}\b", "_____", sentence, count=1, flags=re.IGNORECASE)
        if "_____" not in blanked:
            continue
        distractors = [t for t in doc_terms if t.lower() != key.lower() and len(t) > 4][:24]
        if len(distractors) < 3:
            break
        # Deterministic spread of distractors keeps the draft reproducible.
        picks = [distractors[0], distractors[len(distractors) // 3], distractors[(2 * len(distractors)) // 3]]
        options = [key, *picks]
        options = options[1:] + options[:1]
        used_terms.add(key)
        questions.append(
            {
                "question": f"Fill in the blank: {blanked}",
                "options": options,
                "answer": key,
                "explanation": sentence,
            }
        )
    if not questions and sentences:
        sentence = sentences[0]
        questions.append(
            {
                "question": f"Which statement appears in the material? \"{sentence[:140]}...\"",
                "options": ["This statement is in the material", "This statement is not in the material"],
                "answer": "This statement is in the material",
                "explanation": sentence,
            }
        )
    return questions


def learning_insights(payload: dict[str, Any]) -> dict[str, Any]:
    prompt = (
        "Write a short, advisory learning-insight message for a teacher. Use the given "
        "statistics only. Mention attendance, assignment completion and one practical action. "
        "Do not grade students or claim causation.\n\n"
        f"Course: {payload.get('course_title')}\n"
        f"Attendance rate: {payload.get('attendance_rate')}%\n"
        f"Attendance breakdown: {payload.get('attendance_breakdown')}\n"
        f"Assignments: {payload.get('assignment_stats')}\n"
    )
    result = llm.complete(prompt, max_tokens=350)
    if result:
        return {"insights": result, "provider": llm.provider_name()}

    rate = float(payload.get("attendance_rate") or 0)
    stats = payload.get("assignment_stats") or {}
    total = int(stats.get("total") or 0)
    submitted = int(stats.get("submitted") or 0)
    graded = int(stats.get("graded") or 0)
    average = stats.get("average_marks")
    parts = [f"Attendance is {rate}% across completed sessions."]
    if rate < 75:
        parts.append("This is below the usual 75% institutional expectation, so remind students about the attendance rule.")
    else:
        parts.append("Attendance is within the expected range.")
    if total:
        parts.append(f"{submitted} submission(s) received for {total} assignment(s); {graded} reviewed.")
    else:
        parts.append("No assignments have been published for this course yet.")
    if average is not None:
        parts.append(f"Average reviewed marks are {average}.")
    parts.append("Consider a short recap of the weakest topic in the next class and keep AI drafts under review.")
    return {"insights": " ".join(parts), "provider": "offline-extractive"}
