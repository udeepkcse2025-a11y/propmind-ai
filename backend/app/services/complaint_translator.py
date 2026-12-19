"""Provider-agnostic complaint translation service (tenant -> owner language).

Translates complaint title and description into the owner's preferred_language
while keeping original text intact, preserving technical terms/flat numbers/names,
and retrying once on malformed JSON output.
"""

import json
import logging
import re
from dataclasses import dataclass
from typing import Protocol

import httpx

from app.services.ai_provider import (
    GEMINI_INTERACTIONS_ENDPOINT,
    AIDisabledError,
    AIMalformedOutputError,
    AIProviderError,
    AITimeoutError,
    _extract_model_output_text,
)

logger = logging.getLogger(__name__)

_CODE_FENCE_RE = re.compile(r"^```(?:json)?\s*\n?(.*?)\n?```$", re.DOTALL | re.IGNORECASE)

_LANGUAGE_NAMES: dict[str, str] = {
    "en": "English",
    "ta": "Tamil (தமிழ்)",
    "te": "Telugu (తెలుగు)",
    "hi": "Hindi (हिन्दी)",
    "ml": "Malayalam (മലയാളം)",
}


def base_language_code(code: str | None) -> str:
    """Normalize a BCP-47 tag like 'ta-IN' to its lowercase base subtag 'ta'."""
    if not code:
        return "en"
    return code.strip().lower().split("-")[0] or "en"


@dataclass(frozen=True)
class ComplaintTranslationResult:
    """Validated translation result for a complaint into the owner's language."""

    translated_title: str
    translated_description: str
    target_language: str


class ComplaintTranslatorProvider(Protocol):
    """Protocol allowing Gemini to be swapped or mocked in tests."""

    async def translate_complaint(
        self,
        *,
        title: str,
        description: str,
        source_language: str | None,
        target_language: str,
    ) -> ComplaintTranslationResult: ...


class DisabledComplaintTranslatorProvider:
    """Safe default provider when GEMINI_API_KEY is not configured."""

    async def translate_complaint(
        self,
        *,
        title: str,
        description: str,
        source_language: str | None,
        target_language: str,
    ) -> ComplaintTranslationResult:
        raise AIDisabledError("Complaint translation AI is not configured on this server.")


def _build_translation_prompt(
    *,
    title: str,
    description: str,
    source_language: str | None,
    target_language: str,
) -> str:
    target_name = _LANGUAGE_NAMES.get(base_language_code(target_language), target_language)
    src_name = _LANGUAGE_NAMES.get(base_language_code(source_language), source_language or "auto")
    return (
        "You are a precise residential property maintenance translator for PropMind AI.\n"
        f"Translate the complaint below from {src_name} into {target_name}.\n\n"
        "Respond with ONLY a valid JSON object (no markdown prose outside JSON) with these exact keys:\n"
        '- "translated_title": accurate translation of the title (1 to 200 characters)\n'
        '- "translated_description": accurate translation of the description (1 to 4000 characters)\n\n'
        "Rules:\n"
        "- Keep apartment/flat numbers (e.g. A-101, B-204), people's names, phone numbers, and "
        "standard technical abbreviations (e.g. MCB, CCTV, RO, AC) unchanged.\n"
        "- Do NOT invent extra details, causes, advice, or confidence scores.\n"
        f'- Write strictly in {target_name}.\n\n'
        f"Title: {title}\n"
        f"Description: {description}\n"
    )


def _parse_translation_json(raw_text: str, *, target_language: str) -> ComplaintTranslationResult:
    cleaned = raw_text.strip()
    fence_match = _CODE_FENCE_RE.match(cleaned)
    if fence_match:
        cleaned = fence_match.group(1).strip()

    try:
        parsed = json.loads(cleaned)
    except (json.JSONDecodeError, TypeError) as exc:
        raise AIMalformedOutputError("Translator returned invalid JSON output.") from exc

    if not isinstance(parsed, dict):
        raise AIMalformedOutputError("Translator returned a non-object JSON payload.")

    raw_title = parsed.get("translated_title")
    raw_desc = parsed.get("translated_description")
    if not isinstance(raw_title, str) or not raw_title.strip():
        raise AIMalformedOutputError("Translator output is missing translated_title.")
    if not isinstance(raw_desc, str) or not raw_desc.strip():
        raise AIMalformedOutputError("Translator output is missing translated_description.")

    return ComplaintTranslationResult(
        translated_title=raw_title.strip()[:200],
        translated_description=raw_desc.strip()[:4000],
        target_language=base_language_code(target_language),
    )


class GeminiComplaintTranslatorProvider:
    """Gemini Interactions API translator with one retry on malformed JSON output."""

    def __init__(
        self,
        *,
        api_key: str,
        model: str = "gemini-3.5-flash-lite",
        timeout_seconds: float = 60.0,
        endpoint: str = GEMINI_INTERACTIONS_ENDPOINT,
    ) -> None:
        self._api_key = api_key
        self._model = model
        self._timeout_seconds = timeout_seconds
        self._endpoint = endpoint

    async def _call_once(self, prompt: str, target_language: str) -> ComplaintTranslationResult:
        payload = {
            "model": self._model,
            "input": [{"type": "text", "text": prompt}],
        }
        headers = {
            "x-goog-api-key": self._api_key,
            "Content-Type": "application/json",
        }
        try:
            async with httpx.AsyncClient(timeout=self._timeout_seconds) as client:
                response = await client.post(
                    self._endpoint,
                    headers=headers,
                    json=payload,
                )
        except httpx.TimeoutException as exc:
            logger.warning("Gemini complaint translation timed out (model=%s)", self._model)
            raise AITimeoutError("Complaint translation timed out.") from exc
        except httpx.HTTPError as exc:
            logger.error("Gemini complaint translation HTTP error: %s", type(exc).__name__)
            raise AIProviderError("Unable to reach the complaint translation service.") from exc

        if response.status_code != 200:
            logger.error(
                "Gemini complaint translation returned status=%s model=%s",
                response.status_code,
                self._model,
            )
            raise AIProviderError("Complaint translation service returned an error.")

        try:
            response_data = response.json()
        except ValueError as exc:
            raise AIMalformedOutputError("Translator returned a non-JSON HTTP response.") from exc

        if not isinstance(response_data, dict):
            raise AIMalformedOutputError("Translator returned an unexpected payload type.")

        model_text = _extract_model_output_text(response_data)
        return _parse_translation_json(model_text, target_language=target_language)

    async def translate_complaint(
        self,
        *,
        title: str,
        description: str,
        source_language: str | None,
        target_language: str,
    ) -> ComplaintTranslationResult:
        prompt = _build_translation_prompt(
            title=title,
            description=description,
            source_language=source_language,
            target_language=target_language,
        )
        # Retry once if the model returns malformed JSON / missing fields
        try:
            return await self._call_once(prompt, target_language)
        except AIMalformedOutputError:
            logger.info("Retrying complaint translation once after malformed output.")
            return await self._call_once(prompt, target_language)
