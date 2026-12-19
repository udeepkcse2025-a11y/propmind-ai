"""Provider-agnostic Vision AI draft service using Gemini Interactions API."""

import base64
import json
import logging
import re
from dataclasses import dataclass
from typing import Protocol

import httpx

from app.models.complaint import ComplaintCategory

logger = logging.getLogger(__name__)

GEMINI_INTERACTIONS_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions"
_CODE_FENCE_RE = re.compile(r"^```(?:json)?\s*\n?(.*?)\n?```$", re.DOTALL | re.IGNORECASE)
_ALLOWED_CATEGORIES = tuple(category.value for category in ComplaintCategory)


class AIDisabledError(Exception):
    """Raised when Vision AI is not configured or intentionally disabled."""


class AITimeoutError(Exception):
    """Raised when the Vision AI provider times out."""


class AIMalformedOutputError(Exception):
    """Raised when the Vision AI response cannot be parsed or fails schema validation."""


class AIProviderError(Exception):
    """Raised when the Vision AI provider returns an unexpected error."""


@dataclass(frozen=True)
class VisionDraft:
    """Validated complaint draft returned by a Vision AI provider."""

    suggested_title: str
    suggested_category: ComplaintCategory
    suggested_description: str
    language: str
    is_uncertain: bool
    uncertainty_reason: str | None
    provider_notice: str


class VisionAIProvider(Protocol):
    """Minimal protocol allowing swapping Gemini for another vision provider later."""

    async def analyze_complaint_image(
        self,
        *,
        image_bytes: bytes,
        mime_type: str,
        target_language: str,
    ) -> VisionDraft: ...


class DisabledVisionAIProvider:
    """Safe default provider used when GEMINI_API_KEY is not configured."""

    async def analyze_complaint_image(
        self,
        *,
        image_bytes: bytes,
        mime_type: str,
        target_language: str,
    ) -> VisionDraft:
        raise AIDisabledError(
            "Vision AI analysis is not configured on this server. "
            "You can still submit your complaint manually."
        )


_LANGUAGE_DISPLAY_NAMES: dict[str, str] = {
    "en": "English",
    "ta": "Tamil (தமிழ் — write strictly in Tamil script, never translate into English)",
    "te": "Telugu (తెలుగు — write strictly in Telugu script, never translate into English)",
    "hi": "Hindi (हिन्दी — write strictly in Devanagari script, never translate into English)",
    "ml": "Malayalam (മലയാളം — write strictly in Malayalam script, never translate into English)",
}


def _build_analysis_prompt(target_language: str) -> str:
    categories = ", ".join(_ALLOWED_CATEGORIES)
    lang_key = (target_language or "en").strip().lower().split("-")[0]
    language_instruction = _LANGUAGE_DISPLAY_NAMES.get(
        lang_key,
        f'language code "{target_language}" (do NOT translate back into English)',
    )
    return (
        "You are an assistant for PropMind AI, a residential property maintenance platform. "
        "Analyze the attached image carefully to help a tenant draft a maintenance complaint.\n\n"
        "Respond with ONLY a valid JSON object (no markdown prose outside JSON) with these exact keys:\n"
        '- "suggested_title": concise maintenance issue title (3 to 120 characters)\n'
        f'- "suggested_category": EXACTLY ONE of: {categories}\n'
        '- "suggested_description": factual, clear description of only what is visibly observable '
        "(10 to 800 characters). Do not invent unseen causes or hazards.\n"
        '- "is_uncertain": boolean (true if the photo is blurry, dark, ambiguous, irrelevant, '
        "or does not clearly depict a residential maintenance problem)\n"
        '- "uncertainty_reason": short explanation string if is_uncertain is true, otherwise null\n\n'
        f'Write "suggested_title", "suggested_description", and "uncertainty_reason" in {language_instruction}.\n'
        'Keep "suggested_category" strictly as one of the uppercase English enum values above.\n'
        "Do NOT include priority, severity scores, confidence percentages, or extra keys."
    )


def _extract_model_output_text(response_data: dict[str, object]) -> str:
    """Extract text strictly from steps where type == 'model_output'.

    Ignores thought steps, signatures, and all other metadata.
    """
    steps = response_data.get("steps")
    if not isinstance(steps, list):
        raise AIMalformedOutputError("Vision AI returned an unexpected response structure.")

    parts: list[str] = []
    for step in steps:
        if not isinstance(step, dict):
            continue
        if step.get("type") != "model_output":
            continue
        content = step.get("content")
        if not isinstance(content, list):
            continue
        for item in content:
            if not isinstance(item, dict):
                continue
            if item.get("type") == "text" and isinstance(item.get("text"), str):
                text = item["text"].strip()
                if text:
                    parts.append(text)

    if not parts:
        raise AIMalformedOutputError("Vision AI did not return any text output.")

    return "\n".join(parts)


def _parse_draft_json(raw_text: str, *, target_language: str, provider_notice: str) -> VisionDraft:
    """Treat model output as untrusted: strictly parse JSON and validate all fields."""
    cleaned = raw_text.strip()
    fence_match = _CODE_FENCE_RE.match(cleaned)
    if fence_match:
        cleaned = fence_match.group(1).strip()

    try:
        parsed = json.loads(cleaned)
    except (json.JSONDecodeError, TypeError) as exc:
        raise AIMalformedOutputError("Vision AI returned invalid JSON output.") from exc

    if not isinstance(parsed, dict):
        raise AIMalformedOutputError("Vision AI returned a non-object JSON payload.")

    raw_title = parsed.get("suggested_title")
    raw_description = parsed.get("suggested_description")
    raw_category = parsed.get("suggested_category")
    raw_uncertain = parsed.get("is_uncertain")
    raw_reason = parsed.get("uncertainty_reason")

    if not isinstance(raw_title, str) or not raw_title.strip():
        raise AIMalformedOutputError("Vision AI response is missing a valid suggested_title.")
    if not isinstance(raw_description, str) or not raw_description.strip():
        raise AIMalformedOutputError("Vision AI response is missing a valid suggested_description.")
    if not isinstance(raw_category, str):
        raise AIMalformedOutputError("Vision AI response is missing a valid suggested_category.")
    if not isinstance(raw_uncertain, bool):
        raise AIMalformedOutputError("Vision AI response is missing a boolean is_uncertain flag.")

    try:
        category = ComplaintCategory(raw_category.strip().upper())
    except ValueError as exc:
        raise AIMalformedOutputError(
            "Vision AI returned an unsupported complaint category."
        ) from exc

    title = raw_title.strip()[:200]
    description = raw_description.strip()[:4000]

    reason: str | None = None
    if raw_reason is not None:
        if not isinstance(raw_reason, str):
            raise AIMalformedOutputError("Vision AI returned an invalid uncertainty_reason.")
        stripped_reason = raw_reason.strip()
        if stripped_reason:
            reason = stripped_reason[:500]

    return VisionDraft(
        suggested_title=title,
        suggested_category=category,
        suggested_description=description,
        language=target_language,
        is_uncertain=raw_uncertain,
        uncertainty_reason=reason,
        provider_notice=provider_notice,
    )


class GeminiVisionAIProvider:
    """Gemini Interactions API Vision provider using httpx."""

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

    async def analyze_complaint_image(
        self,
        *,
        image_bytes: bytes,
        mime_type: str,
        target_language: str,
    ) -> VisionDraft:
        encoded_image = base64.b64encode(image_bytes).decode("ascii")
        payload = {
            "model": self._model,
            "input": [
                {"type": "text", "text": _build_analysis_prompt(target_language)},
                {
                    "type": "image",
                    "mime_type": mime_type,
                    "data": encoded_image,
                },
            ],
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
            logger.warning("Gemini Vision API request timed out (model=%s)", self._model)
            raise AITimeoutError(
                "Vision AI analysis timed out. Please try again or enter the complaint manually."
            ) from exc
        except httpx.HTTPError as exc:
            logger.error("Gemini Vision API network error: %s", type(exc).__name__)
            raise AIProviderError(
                "Unable to reach the Vision AI service. Please try again later."
            ) from exc

        if response.status_code != 200:
            logger.error(
                "Gemini Vision API returned non-200 status=%s model=%s",
                response.status_code,
                self._model,
            )
            raise AIProviderError(
                "Vision AI service could not analyze this image right now. "
                "Please try again later or submit your complaint manually."
            )

        try:
            response_data = response.json()
        except ValueError as exc:
            raise AIMalformedOutputError("Vision AI returned a non-JSON HTTP response.") from exc

        if not isinstance(response_data, dict):
            raise AIMalformedOutputError("Vision AI returned an unexpected payload type.")

        model_text = _extract_model_output_text(response_data)
        return _parse_draft_json(
            model_text,
            target_language=target_language,
            provider_notice=(
                f"AI-generated draft using {self._model}. "
                "Please review and edit before submitting."
            ),
        )
