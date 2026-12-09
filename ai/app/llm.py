from __future__ import annotations

import json
import logging
import re
from typing import Any, TypeVar

from openai import APIError, BadRequestError, OpenAI
from pydantic import BaseModel, ValidationError

from .config import Settings

logger = logging.getLogger("ecogyaan.ai.llm")

T = TypeVar("T", bound=BaseModel)

GROQ_OPENAI_BASE_URL = "https://api.groq.com/openai/v1"


class LLMUnavailable(RuntimeError):
    pass


def _content_to_text(content: Any) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, str):
                parts.append(item)
            elif isinstance(item, dict):
                if isinstance(item.get("text"), str):
                    parts.append(item["text"])
                elif isinstance(item.get("content"), str):
                    parts.append(item["content"])
        return "\n".join(parts)
    return str(content)


def extract_json(content: str) -> dict:
    cleaned = _content_to_text(content).strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start >= 0 and end > start:
        parsed = json.loads(cleaned[start : end + 1])
        if isinstance(parsed, dict):
            return parsed
    raise ValueError("Provider response did not contain a JSON object.")


class LLMClient:
    """Groq/OpenAI-compatible chat client used by LangGraph nodes.

    LangGraph is the only agentic orchestration layer. This class is a thin
    transport adapter: it sends messages and parses JSON, with no LangChain
    agents, chains, or prompt templates.
    """

    def __init__(self, settings: Settings):
        self.settings = settings
        self._client: OpenAI | None = None

    @property
    def provider_configured(self) -> bool:
        if self.settings.llm_provider == "groq":
            return bool(self.settings.groq_api_key)
        return bool(self.settings.llm_api_key)

    @property
    def available(self) -> bool:
        return self.provider_configured

    @property
    def model_name(self) -> str:
        return self.settings.llm_model

    def _build_client(self) -> OpenAI:
        if self._client is not None:
            return self._client
        if self.settings.llm_provider == "groq":
            if not self.settings.groq_api_key:
                raise LLMUnavailable("GROQ_API_KEY is not configured.")
            self._client = OpenAI(
                api_key=self.settings.groq_api_key,
                base_url=self.settings.llm_base_url or GROQ_OPENAI_BASE_URL,
                timeout=45.0,
                max_retries=1,
            )
        else:
            if not self.settings.llm_api_key:
                raise LLMUnavailable("LLM_API_KEY is not configured.")
            self._client = OpenAI(
                api_key=self.settings.llm_api_key,
                base_url=self.settings.llm_base_url or None,
                timeout=45.0,
                max_retries=1,
            )
        return self._client

    def _create(
        self,
        messages: list[dict[str, str]],
        *,
        temperature: float | None,
        json_mode: bool,
    ) -> str:
        kwargs = {
            "model": self.settings.llm_model,
            "messages": messages,
            "temperature": self.settings.llm_temperature if temperature is None else temperature,
            "max_tokens": self.settings.llm_max_tokens,
        }
        if json_mode:
            kwargs["response_format"] = {"type": "json_object"}
        try:
            response = self._build_client().chat.completions.create(**kwargs)
        except BadRequestError:
            if not json_mode:
                raise
            kwargs.pop("response_format", None)
            response = self._build_client().chat.completions.create(**kwargs)
        except APIError as exc:
            raise LLMUnavailable(f"Model request failed: {type(exc).__name__}") from exc
        return _content_to_text(response.choices[0].message.content)

    def invoke_text(self, messages: list[dict[str, str]], temperature: float | None = None) -> str:
        return self._create(messages, temperature=temperature, json_mode=False)

    def invoke_json(self, messages: list[dict[str, str]], schema: type[T], temperature: float | None = None) -> T:
        last_error: Exception | None = None
        for attempt in range(2):
            try:
                text = self._create(messages, temperature=temperature, json_mode=True)
                return schema.model_validate(extract_json(text))
            except (ValidationError, ValueError, json.JSONDecodeError) as exc:
                last_error = exc
                logger.warning(
                    "json_validation_failed model=%s attempt=%s error=%s",
                    self.model_name,
                    attempt + 1,
                    type(exc).__name__,
                )
        raise LLMUnavailable(
            f"The model did not return valid structured JSON: {type(last_error).__name__}"
        ) from last_error
