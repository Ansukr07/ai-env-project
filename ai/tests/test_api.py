from __future__ import annotations

from app.schemas import BloomLevel, LevelAnswer, LevelState
from base64 import b64encode
from io import BytesIO
from PIL import Image, ImageDraw, ImageFont
from pathlib import Path
import shutil
import pytest
from app.weakness_analyzer import analyze_weaknesses


def long_text() -> str:
    paragraph = (
        "Clean cardboard belongs in the paper recycling bin. "
        "Food residue contaminates paper recycling, so scrape food into the compost bin first. "
        "Flattened cardboard saves space but does not change which bin it belongs in."
    )
    return "# Waste sorting\n\n" + "\n\n".join([paragraph] * 24)


def test_health(client) -> None:
    response = client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data["embedding_provider"] == "chroma-minilm"
    assert data["llm_ready"] is True


def test_ingest_and_retrieve(client, sample_chunk) -> None:
    ingest = client.post(
        "/ingest",
        json={"action": "upsert", "chunks": [sample_chunk.model_dump(mode="json")]},
    )
    assert ingest.status_code == 200
    assert ingest.json()["ingested"] == 1
    response = client.post(
        "/retrieve",
        json={"topic": "waste", "level": 1, "scope": "global", "k": 2},
    )
    assert response.status_code == 200
    assert response.json()["chunks"]


def test_level_decide_promotes(client) -> None:
    state = LevelState(level=1, streak=2)
    answer = LevelAnswer(
        question_id="q1",
        topic="waste",
        level=BloomLevel.remember,
        correct=True,
    )
    response = client.post(
        "/level/decide",
        json={
            "state": state.model_dump(mode="json"),
            "answer": answer.model_dump(mode="json"),
        },
    )
    assert response.status_code == 200
    data = response.json()
    assert data["promotion"] is True
    assert data["new_level"] == 2


def test_level_replay(client) -> None:
    answers = [
        {
            "question_id": f"q{index}",
            "topic": "waste",
            "level": 1,
            "correct": True,
            "skipped": False,
        }
        for index in range(3)
    ]
    response = client.post("/level/replay", json={"answers": answers})
    assert response.status_code == 200
    data = response.json()
    assert data["state"]["level"] == 2
    assert len(data["traces"]) == 3


def test_weakness_analyze(client) -> None:
    responses = [
        {
            "question_id": f"q{index}",
            "topic": "waste",
            "level": 1,
            "correct": index != 0,
            "skipped": False,
            "misconception": "all-paper-items-are-recyclable" if index == 0 else None,
        }
        for index in range(3)
    ]
    response = client.post("/weakness/analyze", json={"responses": responses})
    assert response.status_code == 200
    data = response.json()
    assert len(data["topics"]) == 5
    assert data["overall"]["answered"] == 3


def test_generate_question_and_cache(client, sample_chunk) -> None:
    client.post("/ingest", json={"action": "upsert", "chunks": [sample_chunk.model_dump(mode="json")]})
    payload = {"topic": "waste", "level": 1, "scope": "global", "k": 3}
    first = client.post("/generate-question", json=payload)
    assert first.status_code == 200
    first_data = first.json()
    assert first_data["status"] == "validated"
    assert first_data["question"]["stem"]
    assert first_data["validation"]["passed"] is True
    assert first_data["attempts"] == 1
    assert first_data["retrieval"] is not None

    second = client.post("/generate-question", json=payload)
    assert second.status_code == 200
    second_data = second.json()
    assert second_data["status"] == "validated"
    assert second_data["attempts"] == 0
    assert second_data["retrieval"] is None


def test_teacher_upload_and_approval_flow(client) -> None:
    headers = {"X-Teacher-Id": "teacher-1", "X-Teacher-Name": "Ms. Green"}
    upload = client.post(
        "/teacher/uploads",
        headers=headers,
        json={"kind": "text", "filename": "lesson.txt", "text": long_text(), "topic": "waste"},
    )
    assert upload.status_code == 200
    record = upload.json()
    assert record["status"] == "pending_review"

    approved = client.post(
        f"/admin/uploads/{record['upload_id']}/approve",
        headers={"X-Staff-Id": "staff-1"},
    )
    assert approved.status_code == 200
    assert approved.json()["status"] == "approved"

    retrieved = client.post(
        "/retrieve",
        json={"topic": "waste", "level": 1, "scope": "teacher", "owner_id": "teacher-1", "k": 5},
    )
    assert retrieved.status_code == 200
    assert retrieved.json()["chunks"]


def test_generate_quiz_uses_notes_without_writing_them_to_chroma(client) -> None:
    notes = (
        "Clean cardboard belongs in the paper recycling bin. "
        "Food residue contaminates paper recycling, so scrape food into the compost bin first."
    )
    response = client.post(
        "/generate-quiz",
        json={
            "topic": "waste",
            "notes": notes,
            "seed_questions": [{"prompt": "How many bins are in the hallway?", "notes": "Count the labeled bins before you choose."}],
        },
    )
    assert response.status_code == 200
    data = response.json()
    assert [item["level"] for item in data["questions"]] == [1, 2, 3]
    assert all(item["status"] == "validated" for item in data["questions"])
    assert all(item["question"]["chunk_ids"] == ["teacher-notes-1"] for item in data["questions"])
    assert {item["question"]["bloom_level"] for item in data["questions"]} == {1, 2, 3}
    assert client.app.state.chunk_store.count() == 0
    assert data["questions"][0]["question"]["prompt_version"] == "bloom-question-v6"


def test_generate_quiz_uses_one_model_call(client) -> None:
    calls = []
    llm = client.app.state.llm
    original = llm.invoke_json

    def wrapped(*args, **kwargs):
        calls.append(kwargs.get("max_tokens"))
        return original(*args, **kwargs)

    llm.invoke_json = wrapped
    notes = (
        "Clean cardboard belongs in the paper recycling bin. "
        "Food residue contaminates paper recycling, so scrape food into the compost bin first."
    )
    response = client.post("/generate-quiz", json={"topic": "waste", "notes": notes})
    assert response.status_code == 200
    assert [item["status"] for item in response.json()["questions"]] == ["validated", "validated", "validated"]
    assert calls == [900]


def test_teacher_can_extract_scanned_pdf_for_bloom_notes_without_ingesting_it(client) -> None:
    font_path = Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf")
    if not font_path.exists() or not shutil.which("tesseract") or not shutil.which("pdftoppm"):
        pytest.skip("OCR system dependencies are unavailable")
    image = Image.new("RGB", (1800, 400), "white")
    font = ImageFont.truetype(str(font_path), 60)
    ImageDraw.Draw(image).text((80, 120), "Waste sorting: clean paper goes in recycling.", font=font, fill="black")
    output = BytesIO()
    image.save(output, format="PDF", resolution=200)
    response = client.post(
        "/teacher/extract-pdf",
        headers={"X-Teacher-Id": "teacher-1"},
        json={"kind": "pdf", "filename": "scanned-notes.pdf", "mime_type": "application/pdf", "content_base64": b64encode(output.getvalue()).decode()},
    )
    assert response.status_code == 200
    assert "Waste sorting" in response.json()["text"]
    assert response.json()["pages"] == 1
    assert client.app.state.chunk_store.count() == 0


def test_generate_quiz_rejects_notes_that_are_too_short(client) -> None:
    response = client.post("/generate-quiz", json={"topic": "waste", "notes": "Too short."})
    assert response.status_code == 422


def test_advise_uses_template_when_no_weak_areas(client) -> None:
    analysis = analyze_weaknesses([])
    response = client.post("/advise", json={"analysis": analysis.model_dump(mode="json")})
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "template"
    assert data["advisory"]["summary"]
