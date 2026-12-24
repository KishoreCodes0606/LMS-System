"""SmartLearn AI service: document indexing, grounded Q&A, summaries and quiz drafts."""

from __future__ import annotations

import os
import threading
import time
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from . import embeddings, feedback, llm, questions, runner, service, store, summary, tutor

_drafting = threading.Lock()
SERVICE_KEY = os.getenv("AI_SERVICE_KEY", "smartlearn-dev-key")

app = FastAPI(
    title="SmartLearn AI Service",
    version="1.0.0",
    description="Retrieval-augmented study assistant. Never writes official academic records.",
)


def require_key(x_ai_key: str | None = Header(default=None)) -> None:
    if x_ai_key != SERVICE_KEY:
        raise HTTPException(status_code=401, detail="Invalid AI service key")


class IngestRequest(BaseModel):
    document_id: str
    course_id: int
    title: str
    text: str = Field(min_length=20, max_length=400_000)
    content_type: str | None = None


class DeleteRequest(BaseModel):
    document_id: str


class Previous(BaseModel):
    question: str = Field(max_length=1000)
    answer: str = Field(max_length=6000)


class AskRequest(BaseModel):
    question: str = Field(min_length=3, max_length=1000)
    course_id: int
    course_title: str | None = None
    allowed_document_ids: list[str] = Field(default_factory=list)
    previous: Previous | None = None


class SummarizeRequest(BaseModel):
    text: str | None = None
    document_id: str | None = None
    allowed_document_ids: list[str] = Field(default_factory=list)


class DraftRequest(BaseModel):
    course_id: int
    allowed_document_ids: list[str] = Field(min_length=1)
    topic: str | None = Field(default=None, max_length=120)
    count: int = Field(default=5, ge=1, le=8)
    known: list[str] = Field(default_factory=list, max_length=300)


class FeedbackRequest(BaseModel):
    task: str = Field(max_length=2000)
    work: str = Field(max_length=12_000)
    course_id: int
    allowed_document_ids: list[str] = Field(min_length=1)


class InsightsRequest(BaseModel):
    course_title: str
    attendance_rate: float
    attendance_breakdown: dict[str, int] = Field(default_factory=dict)
    assignment_stats: dict[str, Any] = Field(default_factory=dict)
    weak_topics: list[str] = Field(default_factory=list)


@app.on_event("startup")
def startup() -> None:
    try:
        store.init_db()
    except Exception as error:  # keep the service up; ingest and retrieval report the error
        print(f"WARNING: cannot prepare the chunk store: {error}")
    runner.start(on_ready=service.refresh_index)


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "smartlearn-ai",
        "llm_provider": llm.provider_name(),
        "tutor_provider": llm.tutor_provider(),
        "tutor_loading": runner.loading(),
        "embedding_provider": embeddings.provider_name(),
        **store.stats(),
    }


@app.post("/ingest", dependencies=[Depends(require_key)])
def ingest(request: IngestRequest) -> dict[str, Any]:
    try:
        chunks = service.ingest(request.document_id, request.course_id, request.title, request.text)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    return {"document_id": request.document_id, "chunks": chunks}


@app.post("/documents/delete", dependencies=[Depends(require_key)])
def delete_document(request: DeleteRequest) -> dict[str, int]:
    return {"deleted": store.delete_document(request.document_id)}


@app.post("/tutor/ask", dependencies=[Depends(require_key)])
def ask(request: AskRequest) -> dict[str, Any]:
    started = time.perf_counter()
    result = tutor.answer(
        question=request.question,
        course_id=request.course_id,
        course_title=request.course_title or f"Course {request.course_id}",
        allowed=request.allowed_document_ids,
        previous=request.previous.model_dump() if request.previous else None,
    )
    result["latency_ms"] = int((time.perf_counter() - started) * 1000)
    return result


@app.post("/summarize", dependencies=[Depends(require_key)])
def summarize(request: SummarizeRequest) -> dict[str, Any]:
    text = request.text
    if not text and request.document_id:
        chunks = store.get_document_chunks(request.document_id)
        text = "\n\n".join(chunk["text"] for chunk in chunks)
    if not text:
        raise HTTPException(status_code=400, detail="Provide text or a document_id")
    return summary.summarise(text)


@app.post("/questions/draft", dependencies=[Depends(require_key)])
def questions_draft(request: DraftRequest) -> dict[str, Any]:
    """Questions about one topic, or about whole documents when no topic is given."""
    if request.topic:
        passages = tutor.retrieve(request.topic, request.course_id, request.allowed_document_ids)[:3]
    else:
        passages = [chunk for document in request.allowed_document_ids for chunk in store.get_document_chunks(document) if chunk["course_id"] == request.course_id][:8]
    if not passages:
        return {"questions": [], "dropped": 0, "provider": "none", "covered": False}
    if llm.tutor_provider() == "quotes":
        text = "\n\n".join(passage["text"] for passage in passages)
        return {"questions": service.offline_quiz(text, request.count), "dropped": 0, "provider": "rules", "covered": True}
    # One draft at a time, so that a place at the model always stays free for a student.
    if not _drafting.acquire(timeout=60):
        raise HTTPException(status_code=429, detail="Somebody else is drafting questions")
    try:
        return {**questions.draft(passages, request.topic, request.count, request.known), "covered": True}
    finally:
        _drafting.release()


@app.post("/feedback/suggest", dependencies=[Depends(require_key)])
def feedback_suggest(request: FeedbackRequest) -> dict[str, Any]:
    """Comments on student work, from the local model only. Without it: available is false."""
    if not runner.ready(runner.CHAT) or not runner.ready(runner.EMBED):
        return {"points": [], "available": False}
    passages: list[dict[str, Any]] = []
    # The task finds what should be there, the work finds what it talks about.
    for query in (request.task[:900], request.work[:900]):
        for passage in tutor.retrieve(query, request.course_id, request.allowed_document_ids, private=True):
            if passage["text"] not in [other["text"] for other in passages]:
                passages.append(passage)
    if not _drafting.acquire(timeout=60):
        raise HTTPException(status_code=429, detail="Somebody else is using the AI")
    try:
        result = feedback.suggest(request.task, request.work, passages)
    finally:
        _drafting.release()
    return {"points": [], "available": False} if result is None else {"points": result["points"], "available": True}


@app.post("/insights", dependencies=[Depends(require_key)])
def insights(request: InsightsRequest) -> dict[str, Any]:
    return service.learning_insights(request.model_dump())
