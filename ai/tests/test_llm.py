from __future__ import annotations

from types import SimpleNamespace

import httpx
import pytest
from openai import RateLimitError

from app.config import Settings
from app.llm import LLMClient, LLMUnavailable, reset_rate_limit_gate, retry_after_seconds
from app.prompts import NOTES_EXCERPT_CHARS, generation_messages
from app.schemas import RetrievedChunk
from app.curriculum import Topic
from app.validators import BlindSolveJudgement


def _settings(tmp_path) -> Settings:
    settings = Settings(
        data_dir=tmp_path,
        llm_provider="openai_compatible",
        llm_api_key="test-key",
        llm_base_url="http://127.0.0.1:9/v1",
        llm_max_tokens=900,
        llm_validation_max_tokens=160,
    )
    settings.ensure_dirs()
    return settings


def _rate_limit(retry_after: str) -> RateLimitError:
    request = httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")
    response = httpx.Response(
        429,
        headers={"retry-after": retry_after},
        request=request,
        json={"error": {"message": f"try again in {retry_after}s"}},
    )
    return RateLimitError(f"try again in {retry_after}s", response=response, body=None)


def _completion(content: str):
    return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=content))])


class ScriptedCompletions:
    def __init__(self, outcomes):
        self.outcomes = list(outcomes)
        self.calls = []

    def create(self, **kwargs):
        self.calls.append(kwargs)
        outcome = self.outcomes.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome


def _client(tmp_path, outcomes) -> tuple[LLMClient, ScriptedCompletions]:
    reset_rate_limit_gate()
    completions = ScriptedCompletions(outcomes)
    client = LLMClient(_settings(tmp_path))
    client._client = SimpleNamespace(chat=SimpleNamespace(completions=completions))
    return client, completions


def test_retry_after_reads_header_and_message() -> None:
    assert retry_after_seconds(_rate_limit("3.5")) == 3.5
    assert retry_after_seconds(RuntimeError("Please try again in 250ms")) == 0.25
    assert retry_after_seconds(RuntimeError("busy")) == 2.0


def test_option_index_validates_with_small_output_budget(tmp_path, monkeypatch) -> None:
    slept = []
    monkeypatch.setattr("app.llm.time.sleep", lambda seconds: slept.append(seconds))
    client, completions = _client(
        tmp_path,
        [_completion('{"option_index": 1, "reason": "second option matches"}')],
    )
    judgement = client.invoke_json(
        [{"role": "user", "content": "choose"}],
        BlindSolveJudgement,
        max_tokens=160,
    )
    assert judgement.answer_index == 1
    assert completions.calls[0]["max_tokens"] == 160
    assert slept == []


def test_rate_limit_waits_once_then_succeeds(tmp_path, monkeypatch) -> None:
    slept = []
    monkeypatch.setattr("app.llm.time.sleep", lambda seconds: slept.append(seconds))
    client, completions = _client(
        tmp_path,
        [
            _rate_limit("4"),
            _completion('{"answer_index": 0, "reason": "first option"}'),
        ],
    )
    judgement = client.invoke_json(
        [{"role": "user", "content": "choose"}],
        BlindSolveJudgement,
        max_tokens=160,
    )
    assert judgement.answer_index == 0
    assert len(completions.calls) == 2
    assert slept == [4.0]


def test_second_rate_limit_stops(tmp_path, monkeypatch) -> None:
    slept = []
    monkeypatch.setattr("app.llm.time.sleep", lambda seconds: slept.append(seconds))
    client, _completions = _client(tmp_path, [_rate_limit("2"), _rate_limit("60")])
    with pytest.raises(LLMUnavailable, match="RateLimitError"):
        client.invoke_json(
            [{"role": "user", "content": "choose"}],
            BlindSolveJudgement,
            max_tokens=160,
        )
    assert slept == [2.0]


def test_generation_prompt_shortens_notes() -> None:
    notes = "Clean cardboard belongs in the paper recycling bin. " + ("extra detail " * 400)
    chunk = RetrievedChunk(
        chunk_id="teacher-notes",
        source_id="teacher-notes",
        source_version=1,
        topic=Topic.waste,
        scope="teacher",
        text=notes,
        token_count=40,
        heading="Teacher notes",
        status="pending_review",
    )
    user = generation_messages(
        topic="waste",
        level=1,
        chunks=[chunk],
        recent_stems=[],
        misconceptions=[],
    )[-1]["content"]
    assert "Clean cardboard belongs in the paper recycling bin." in user
    assert notes not in user
    assert len(user) < NOTES_EXCERPT_CHARS + 1500
