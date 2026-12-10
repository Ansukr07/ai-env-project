from __future__ import annotations

import logging
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import Settings, get_settings
from .graphs import (
    build_advisory_graph,
    build_generation_graph,
    initial_advisory_state,
    initial_generation_state,
)
from .level_controller import record_answer, replay_bloom_decision, replay_level_state
from .llm import LLMClient
from .retrieval import HybridRetriever
from .schemas import (
    AdviseRequest,
    AdviseResponse,
    GenerateQuestionRequest,
    GenerateQuestionResponse,
    GenerateQuizRequest,
    GenerateQuizResponse,
    QuizLevelResult,
    HealthResponse,
    IngestRequest,
    IngestResponse,
    LevelDecisionRequest,
    LevelDecisionResponse,
    LevelReplayRequest,
    LevelReplayResponse,
    RetrieveRequest,
    RetrieveResponse,
    TeacherUploadRecord,
    TeacherUploadRequest,
    UploadReviewRequest,
    UploadTopicRequest,
    ValidationResult,
    WeaknessAnalyzeRequest,
    WeaknessAnalysis,
)
from .store import AuditLog, ChromaChunkStore, QuestionCacheStore, UploadStore
from .teacher_pipeline import TeacherPipeline
from .teacher_pipeline.extraction import (
    ExtractionError,
    UploadValidationError,
    clean_text,
    decode_base64,
    extract_pdf,
    scan_bytes,
    validate_upload,
)
from .validators import validate_dedupe
from .weakness_analyzer import analyze_weaknesses

logger = logging.getLogger("ecogyaan.ai.api")


def _translate_error(exc: Exception) -> None:
    if isinstance(exc, KeyError):
        raise HTTPException(status_code=404, detail=str(exc).strip("'")) from exc
    if isinstance(exc, PermissionError):
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    if isinstance(exc, ValueError):
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    raise exc


def create_app(
    settings: Settings | None = None,
    *,
    chunk_store: ChromaChunkStore | None = None,
    retriever: HybridRetriever | None = None,
    llm: LLMClient | None = None,
    cache: QuestionCacheStore | None = None,
    upload_store: UploadStore | None = None,
    audit: AuditLog | None = None,
    pipeline: TeacherPipeline | None = None,
) -> FastAPI:
    settings = settings or get_settings()
    settings.ensure_dirs()
    chunk_store = chunk_store or ChromaChunkStore(
        path=settings.chroma_dir,
        collection_name=settings.chroma_collection,
    )
    retriever = retriever or HybridRetriever(chunk_store, default_k=settings.retrieval_k)
    cache = cache or QuestionCacheStore(settings.questions_path)
    upload_store = upload_store or UploadStore(settings.uploads_path)
    audit = audit or AuditLog(settings.audit_path)
    llm = llm or LLMClient(settings)
    pipeline = pipeline or TeacherPipeline(
        settings=settings,
        upload_store=upload_store,
        chunk_store=chunk_store,
        retriever=retriever,
        question_cache=cache,
        audit=audit,
    )
    generation_graph = build_generation_graph(retriever, llm, cache)
    advisory_graph = build_advisory_graph(retriever, llm)

    app = FastAPI(
        title="EcoGyaan AI",
        version="0.1.0",
        description="LangGraph-only Bloom-adaptive RAG service with ChromaDB retrieval.",
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.state.settings = settings
    app.state.chunk_store = chunk_store
    app.state.retriever = retriever
    app.state.llm = llm
    app.state.cache = cache
    app.state.upload_store = upload_store
    app.state.audit = audit
    app.state.pipeline = pipeline
    app.state.generation_graph = generation_graph
    app.state.advisory_graph = advisory_graph

    @app.middleware("http")
    async def request_id_middleware(request: Request, call_next):
        request_id = request.headers.get("x-request-id") or uuid4().hex
        response = await call_next(request)
        response.headers["x-request-id"] = request_id
        return response

    @app.get("/health", response_model=HealthResponse)
    def health() -> HealthResponse:
        return HealthResponse(
            status="ok",
            service=settings.app_name,
            provider_configured=bool(getattr(llm, "provider_configured", True)),
            model=str(getattr(llm, "model_name", settings.llm_model)),
            embedding_provider="chroma-minilm",
            chunk_count=chunk_store.count(),
            llm_ready=bool(getattr(llm, "available", True)),
        )

    @app.get("/ready")
    def ready():
        llm_ready = bool(getattr(llm, "available", True))
        payload = {
            "status": "ready" if llm_ready else "degraded",
            "llm_ready": llm_ready,
            "chunks": chunk_store.count(),
            "embedding_model": "all-MiniLM-L6-v2",
        }
        return JSONResponse(status_code=200 if llm_ready else 503, content=payload)

    @app.post("/ingest", response_model=IngestResponse)
    def ingest(request: IngestRequest) -> IngestResponse:
        if request.action == "upsert":
            ingested = retriever.ingest(request.chunks)
            deleted = 0
        else:
            ingested = 0
            deleted = retriever.delete_source(request.source_id or "", request.source_version)
        return IngestResponse(
            action=request.action,
            ingested=ingested,
            deleted=deleted,
            index_size=chunk_store.count(),
        )

    @app.post("/retrieve", response_model=RetrieveResponse)
    def retrieve(request: RetrieveRequest) -> RetrieveResponse:
        return retriever.retrieve(
            topic=request.topic.value,
            level=int(request.level),
            scope=request.scope,
            owner_id=request.owner_id,
            query=request.query,
            k=request.k,
        )

    @app.post("/generate-question", response_model=GenerateQuestionResponse)
    def generate_question(request: GenerateQuestionRequest) -> GenerateQuestionResponse:
        state = initial_generation_state(
            topic=request.topic.value,
            level=int(request.level),
            scope=request.scope,
            owner_id=request.owner_id,
            k=request.k,
            recent_stems=[] if request.prefetch else request.recent_stems,
        )
        try:
            result = generation_graph.invoke(state)
        except Exception as exc:
            logger.exception("generation_graph_failed")
            raise HTTPException(status_code=500, detail=f"Generation graph failed: {type(exc).__name__}") from exc
        status = "validated" if result.get("status") == "validated" else "rejected"
        return GenerateQuestionResponse(
            status=status,
            question=result.get("question"),
            validation=result.get("validation"),
            retrieval=result.get("retrieval"),
            attempts=int(result.get("attempts", 0)),
            error=result.get("error"),
        )

    @app.post("/generate-quiz", response_model=GenerateQuizResponse)
    def generate_quiz(request: GenerateQuizRequest) -> GenerateQuizResponse:
        """Write one validated item at each Bloom level.

        Retrieval uses the approved Chroma corpus. Teacher notes stay on this
        request and are not stored in the vector collection.
        """
        recent = [item.prompt.strip() for item in request.seed_questions if item.prompt.strip()]
        questions: list[QuizLevelResult] = []
        seeds = [item.model_dump() for item in request.seed_questions]
        def generate_level(level: int) -> dict:
            state = initial_generation_state(
                topic=request.topic.value,
                level=level,
                scope=request.scope,
                owner_id=request.owner_id,
                query=request.notes[:500] or None,
                k=request.k,
                recent_stems=list(recent),
                notes=request.notes,
                seed_questions=seeds,
                fast_validation=True,
            )
            return generation_graph.invoke(state)

        # The levels have independent retrieval and model calls. Keep the
        # response ordered while overlapping the slow provider requests.
        with ThreadPoolExecutor(max_workers=3) as executor:
            futures = {level: executor.submit(generate_level, level) for level in (1, 2, 3)}
            for level, future in futures.items():
                try:
                    result = future.result()
                except Exception as exc:
                    logger.exception("generation_quiz_level_failed level=%s", level)
                    questions.append(QuizLevelResult(level=level, status="rejected", error=type(exc).__name__))
                    continue
                question = result.get("question") if result.get("status") == "validated" else None
                if question is not None and not validate_dedupe(question.stem, recent).passed:
                    questions.append(QuizLevelResult(level=level, status="rejected", error="Question is too similar to another question in this quiz."))
                elif question is not None:
                    recent.append(question.stem)
                    questions.append(QuizLevelResult(level=level, status="validated", question=question))
                else:
                    questions.append(QuizLevelResult(
                        level=level,
                        status="rejected",
                        error=result.get("error") or "Question generation failed validation.",
                    ))
        return GenerateQuizResponse(topic=request.topic.value, questions=questions)

    @app.post("/advise", response_model=AdviseResponse)
    def advise(request: AdviseRequest) -> AdviseResponse:
        state = initial_advisory_state(
            analysis=request.analysis,
            scope=request.scope,
            owner_id=request.owner_id,
            k=request.k,
        )
        try:
            result = advisory_graph.invoke(state)
        except Exception as exc:
            logger.exception("advisory_graph_failed")
            raise HTTPException(status_code=500, detail=f"Advisory graph failed: {type(exc).__name__}") from exc
        advisory = result.get("advisory")
        if advisory is None:
            raise HTTPException(status_code=500, detail="Advisory graph produced no advisory.")
        validation = result.get("validation") or ValidationResult(
            passed=False,
            score=0.0,
            reason="No advisory validation was produced.",
        )
        return AdviseResponse(
            advisory=advisory,
            validation=validation,
            evidence=result.get("evidence", []),
            chunks=result.get("chunks_by_topic", {}),
            status="template" if result.get("template") else "validated",
            attempts=int(result.get("attempts", 0)),
        )

    @app.post("/level/decide", response_model=LevelDecisionResponse)
    def level_decide(request: LevelDecisionRequest) -> LevelDecisionResponse:
        return record_answer(
            request.state,
            request.answer,
            demote_after_wrong_streak=request.demote_after_wrong_streak,
        )

    @app.post("/level/replay", response_model=LevelReplayResponse)
    def level_replay(request: LevelReplayRequest) -> LevelReplayResponse:
        state = replay_level_state(
            request.answers,
            initial_level=request.initial_level,
            demote_after_wrong_streak=request.demote_after_wrong_streak,
        )
        traces = replay_bloom_decision(
            request.answers,
            initial_level=request.initial_level,
            demote_after_wrong_streak=request.demote_after_wrong_streak,
        )
        return LevelReplayResponse(state=state, traces=traces)

    @app.post("/weakness/analyze", response_model=WeaknessAnalysis)
    def weakness_analyze(request: WeaknessAnalyzeRequest) -> WeaknessAnalysis:
        return analyze_weaknesses(
            request.responses,
            weights=request.weights,
            max_weak_areas=request.max_weak_areas,
        )

    @app.post("/teacher/uploads", response_model=TeacherUploadRecord)
    def teacher_upload(
        request: TeacherUploadRequest,
        owner_id: str = Header(..., alias="X-Teacher-Id"),
        teacher_name: str | None = Header(default=None, alias="X-Teacher-Name"),
    ) -> TeacherUploadRecord:
        try:
            record = pipeline.create_upload(request, owner_id=owner_id, teacher_name=teacher_name)
        except (KeyError, PermissionError, ValueError) as exc:
            _translate_error(exc)
        if record.status == "rejected":
            raise HTTPException(
                status_code=400,
                detail={
                    "upload_id": record.upload_id,
                    "status": record.status,
                    "reason": record.rejection_reason,
                },
            )
        return record

    @app.post("/teacher/extract-pdf")
    def extract_teacher_pdf(
        request: TeacherUploadRequest,
        owner_id: str = Header(..., alias="X-Teacher-Id"),
    ) -> dict:
        if request.kind != "pdf" or not owner_id.strip():
            raise HTTPException(status_code=400, detail="Choose a PDF while signed in as a teacher.")
        try:
            content = decode_base64(request.content_base64 or "")
            validate_upload(
                kind="pdf",
                filename=request.filename,
                mime_type=request.mime_type,
                size_bytes=len(content),
                max_bytes=settings.teacher_upload_max_bytes,
            )
            scan = scan_bytes(content, filename=request.filename, clamav_host=settings.clamav_host, clamav_port=settings.clamav_port)
            if not scan.clean:
                raise UploadValidationError("The PDF could not be accepted for extraction.")
            document = extract_pdf(content, ocr_enabled=settings.ocr_enabled)
            text = clean_text(document.text)
            if len(text) < 40:
                raise ExtractionError("The PDF did not contain enough readable text. Try a clearer scan.")
        except (UploadValidationError, ExtractionError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if len(text) > 200000:
            raise HTTPException(status_code=400, detail="The PDF contains more than 200,000 characters. Choose a shorter document.")
        return {"text": text, "pages": document.pages, "truncated": False}

    @app.get("/teacher/uploads", response_model=list[TeacherUploadRecord])
    def teacher_uploads(
        owner_id: str = Header(..., alias="X-Teacher-Id"),
        status: str | None = None,
    ) -> list[TeacherUploadRecord]:
        return pipeline.list_uploads(owner_id=owner_id, status=status)

    @app.get("/teacher/uploads/{upload_id}", response_model=TeacherUploadRecord)
    def teacher_upload_detail(
        upload_id: str,
        owner_id: str = Header(..., alias="X-Teacher-Id"),
    ) -> TeacherUploadRecord:
        try:
            return pipeline.get_upload(upload_id, owner_id=owner_id)
        except (KeyError, PermissionError, ValueError) as exc:
            _translate_error(exc)

    @app.post("/teacher/uploads/{upload_id}/topic", response_model=TeacherUploadRecord)
    def teacher_confirm_topic(
        upload_id: str,
        request: UploadTopicRequest,
        owner_id: str = Header(..., alias="X-Teacher-Id"),
    ) -> TeacherUploadRecord:
        try:
            return pipeline.confirm_topic(upload_id, owner_id=owner_id, topic=request.topic)
        except (KeyError, PermissionError, ValueError) as exc:
            _translate_error(exc)

    @app.post("/teacher/uploads/{upload_id}/archive", response_model=TeacherUploadRecord)
    def teacher_archive(
        upload_id: str,
        request: UploadReviewRequest | None = None,
        owner_id: str = Header(..., alias="X-Teacher-Id"),
    ) -> TeacherUploadRecord:
        try:
            return pipeline.archive(upload_id, owner_id=owner_id, note=request.note if request else None)
        except (KeyError, PermissionError, ValueError) as exc:
            _translate_error(exc)

    @app.get("/admin/uploads", response_model=list[TeacherUploadRecord])
    def admin_uploads(
        staff_id: str = Header(..., alias="X-Staff-Id"),
        status: str | None = None,
    ) -> list[TeacherUploadRecord]:
        _ = staff_id
        return pipeline.list_uploads(owner_id=None, status=status)

    @app.post("/admin/uploads/{upload_id}/approve", response_model=TeacherUploadRecord)
    def admin_approve(
        upload_id: str,
        request: UploadReviewRequest | None = None,
        staff_id: str = Header(..., alias="X-Staff-Id"),
    ) -> TeacherUploadRecord:
        try:
            return pipeline.approve(upload_id, reviewer=staff_id)
        except (KeyError, PermissionError, ValueError) as exc:
            _translate_error(exc)

    @app.post("/admin/uploads/{upload_id}/reject", response_model=TeacherUploadRecord)
    def admin_reject(
        upload_id: str,
        request: UploadReviewRequest | None = None,
        staff_id: str = Header(..., alias="X-Staff-Id"),
    ) -> TeacherUploadRecord:
        try:
            return pipeline.reject(upload_id, reviewer=staff_id, note=request.note if request else None)
        except (KeyError, PermissionError, ValueError) as exc:
            _translate_error(exc)

    @app.post("/admin/uploads/{upload_id}/revoke", response_model=TeacherUploadRecord)
    def admin_revoke(
        upload_id: str,
        request: UploadReviewRequest | None = None,
        staff_id: str = Header(..., alias="X-Staff-Id"),
    ) -> TeacherUploadRecord:
        try:
            return pipeline.revoke(upload_id, reviewer=staff_id, note=request.note if request else None)
        except (KeyError, PermissionError, ValueError) as exc:
            _translate_error(exc)

    @app.post("/admin/uploads/expire")
    def admin_expire(staff_id: str = Header(..., alias="X-Staff-Id")):
        _ = staff_id
        return {"expired": pipeline.expire_due()}

    return app
