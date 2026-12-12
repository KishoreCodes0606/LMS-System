"""RAG, summarisation, quiz drafting and learning-insight helpers."""

from __future__ import annotations

import re
from typing import Any

from . import embeddings, llm, store

CHUNK_SIZE = 900
CHUNK_OVERLAP = 150
MIN_SCORE = 0.12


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
        if len(current) + len(paragraph) + 2 <= size:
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
    vectors = embeddings.embed(chunks)
    return store.replace_document(document_id, course_id, title, chunks, vectors)


def _sentences(text: str) -> list[str]:
    parts = re.split(r"(?<=[.!?])\s+", text.replace("\n", " "))
    return [p.strip() for p in parts if len(p.strip()) > 30]


def extractive_answer(question: str, passages: list[dict[str, Any]]) -> str:
    query_terms = set(embeddings.tokenize(question))
    scored: list[tuple[float, str]] = []
    for passage in passages:
        for sentence in _sentences(passage["text"]):
            terms = set(embeddings.tokenize(sentence))
            if not terms:
                continue
            overlap = len(query_terms & terms) / (len(query_terms) or 1)
            scored.append((overlap + passage["score"] * 0.4, sentence))
    scored.sort(key=lambda item: item[0], reverse=True)
    picked: list[str] = []
    for _, sentence in scored[:6]:
        if sentence not in picked:
            picked.append(sentence)
        if len(picked) == 3:
            break
    if not picked:
        return "The approved course material does not contain a clear answer to this question."
    body = " ".join(picked)
    references = ", ".join(sorted({f"[{i + 1}]" for i in range(len(passages))}))
    return f"From the approved course notes {references}: {body}"


def tutor(question: str, course_id: int, course_title: str, allowed_document_ids: list[str]) -> dict[str, Any]:
    query_vector = embeddings.embed([question])[0]
    passages = store.search(course_id, allowed_document_ids, query_vector, top_k=4)
    passages = [p for p in passages if p["score"] >= MIN_SCORE]
    if not passages:
        return {
            "answer": (
                "The approved material for this course does not cover that question. "
                "Try rephrasing it, or ask your teacher to add a resource on this topic."
            ),
            "sources": [],
            "grounded": False,
            "provider": llm.provider_name(),
            "latency_ms": 0,
        }

    context = "\n\n".join(f"[{i + 1}] ({p['title']})\n{p['text'][:1200]}" for i, p in enumerate(passages))
    prompt = (
        f"Course: {course_title}\n\nApproved passages:\n{context}\n\n"
        f"Student question: {question}\n\n"
        "Answer in 4 to 8 sentences. Cite passage numbers such as [1]. If the passages are "
        "insufficient, say so clearly."
    )
    answer = llm.complete(prompt)
    if not answer:
        answer = extractive_answer(question, passages)

    sources = [
        {
            "document_id": p["document_id"],
            "title": p["title"],
            "chunk_index": p["chunk_index"],
            "score": p["score"],
            "snippet": p["text"][:280],
        }
        for p in passages
    ]
    return {
        "answer": answer,
        "sources": sources,
        "grounded": True,
        "provider": llm.provider_name(),
    }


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
