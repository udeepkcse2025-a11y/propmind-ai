"""Provider-agnostic multilingual complaint normalization service.

Preserves original complaint text and extracts canonical English summaries plus
structured area, component, issue_type, and symptom tags using the existing
Gemini Interactions API architecture. Never invents symptoms or confidence scores.
"""

import json
import logging
import re
from dataclasses import dataclass
from typing import Protocol

import httpx

from app.models.complaint import ComplaintCategory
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

SUPPORTED_LANGUAGES = frozenset({"en", "ta", "te", "hi", "ml"})

ALLOWED_AREAS = frozenset(
    {
        "bathroom",
        "kitchen",
        "balcony",
        "bedroom",
        "living_room",
        "corridor",
        "common_area",
        "lift",
        "shaft",
        "exterior",
        "unknown",
    }
)

ALLOWED_COMPONENTS = frozenset(
    {
        "drain",
        "floor_drain",
        "toilet",
        "sink",
        "tap",
        "shower",
        "pipe",
        "wall",
        "ceiling",
        "switchboard",
        "wiring",
        "light",
        "lift_door",
        "lift_motor",
        "pump",
        "unknown",
    }
)

ALLOWED_ISSUE_TYPES = frozenset(
    {
        "drain_blockage",
        "slow_drainage",
        "sewage_backflow",
        "foul_odor",
        "tap_leak",
        "sink_leak",
        "shower_leak",
        "pipe_leak",
        "seepage",
        "low_pressure",
        "power_trip",
        "wiring_spark",
        "light_out",
        "lift_stuck",
        "lift_vibration",
        "structural_crack",
        "cleaning_issue",
        "security_issue",
        "other",
    }
)


@dataclass(frozen=True)
class NormalizedComplaintResult:
    """Validated structured normalization result for a single complaint."""

    original_language: str
    normalized_title: str
    normalized_description: str
    area: str
    component: str
    issue_type: str
    symptoms: tuple[str, ...]

    def to_symptoms_json(self) -> dict[str, object]:
        """Serialize structured attributes for Complaint.normalized_symptoms JSONB."""
        return {
            "area": self.area,
            "component": self.component,
            "issue_type": self.issue_type,
            "symptoms": list(self.symptoms),
        }


class ComplaintNormalizerProvider(Protocol):
    """Protocol allowing Gemini to be swapped or mocked cleanly in tests."""

    async def normalize_complaint(
        self,
        *,
        title: str,
        description: str,
        category: ComplaintCategory,
        language_hint: str | None,
    ) -> NormalizedComplaintResult: ...


class DisabledComplaintNormalizerProvider:
    """Safe default provider when GEMINI_API_KEY is not configured."""

    async def normalize_complaint(
        self,
        *,
        title: str,
        description: str,
        category: ComplaintCategory,
        language_hint: str | None,
    ) -> NormalizedComplaintResult:
        raise AIDisabledError(
            "Complaint normalization AI is not configured on this server."
        )


def _build_normalization_prompt(
    *,
    title: str,
    description: str,
    category: ComplaintCategory,
    language_hint: str | None,
) -> str:
    areas = ", ".join(sorted(ALLOWED_AREAS))
    components = ", ".join(sorted(ALLOWED_COMPONENTS))
    issue_types = ", ".join(sorted(ALLOWED_ISSUE_TYPES))
    hint = language_hint or "unknown"

    return (
        "You are a multilingual maintenance complaint normalizer for PropMind AI. "
        "The complaint may be written in English (en), Tamil (ta), Telugu (te), "
        "Hindi (hi), or Malayalam (ml), or mixed script.\n\n"
        "Respond with ONLY a valid JSON object (no prose outside JSON) with these exact keys:\n"
        '- "original_language": ISO code ("en", "ta", "te", "hi", "ml", or detected code)\n'
        '- "normalized_title": concise factual English title (3 to 180 chars)\n'
        '- "normalized_description": accurate factual English translation/meaning preserving all stated details\n'
        f'- "area": EXACTLY ONE of: {areas}\n'
        f'- "component": EXACTLY ONE of: {components}\n'
        f'- "issue_type": EXACTLY ONE of: {issue_types}\n'
        '- "symptoms": JSON array of short lowercase snake_case symptom strings explicitly stated '
        'in the complaint (e.g. ["slow_drainage", "sewage_backflow"]). Do NOT invent unseen symptoms.\n\n'
        "Rules:\n"
        "- Distinguish bathroom drainage issues from kitchen tap/sink leaks.\n"
        "- Do NOT include confidence scores, probabilities, priority, or extra keys.\n\n"
        f"Category hint: {category.value}\n"
        f"Language hint: {hint}\n"
        f"Original title: {title}\n"
        f"Original description: {description}\n"
    )


def _parse_normalization_json(raw_text: str) -> NormalizedComplaintResult:
    """Strictly parse and validate model output as untrusted data."""
    cleaned = raw_text.strip()
    fence_match = _CODE_FENCE_RE.match(cleaned)
    if fence_match:
        cleaned = fence_match.group(1).strip()

    try:
        parsed = json.loads(cleaned)
    except (json.JSONDecodeError, TypeError) as exc:
        raise AIMalformedOutputError(
            "Complaint normalizer returned invalid JSON output."
        ) from exc

    if not isinstance(parsed, dict):
        raise AIMalformedOutputError(
            "Complaint normalizer returned a non-object JSON payload."
        )

    raw_lang = parsed.get("original_language")
    raw_title = parsed.get("normalized_title")
    raw_desc = parsed.get("normalized_description")
    raw_area = parsed.get("area")
    raw_component = parsed.get("component")
    raw_issue_type = parsed.get("issue_type")
    raw_symptoms = parsed.get("symptoms")

    if not isinstance(raw_lang, str) or not raw_lang.strip():
        raise AIMalformedOutputError("Missing valid original_language.")
    if not isinstance(raw_title, str) or not raw_title.strip():
        raise AIMalformedOutputError("Missing valid normalized_title.")
    if not isinstance(raw_desc, str) or not raw_desc.strip():
        raise AIMalformedOutputError("Missing valid normalized_description.")
    if not isinstance(raw_area, str):
        raise AIMalformedOutputError("Missing valid area.")
    if not isinstance(raw_component, str):
        raise AIMalformedOutputError("Missing valid component.")
    if not isinstance(raw_issue_type, str):
        raise AIMalformedOutputError("Missing valid issue_type.")
    if not isinstance(raw_symptoms, list):
        raise AIMalformedOutputError("Missing valid symptoms list.")

    area = raw_area.strip().lower()
    if area not in ALLOWED_AREAS:
        area = "unknown"

    component = raw_component.strip().lower()
    if component not in ALLOWED_COMPONENTS:
        component = "unknown"

    issue_type = raw_issue_type.strip().lower()
    if issue_type not in ALLOWED_ISSUE_TYPES:
        issue_type = "other"

    symptoms: list[str] = []
    seen: set[str] = set()
    for item in raw_symptoms:
        if not isinstance(item, str):
            continue
        norm_sym = re.sub(r"[^a-z0-9_]+", "_", item.strip().lower()).strip("_")
        if norm_sym and norm_sym not in seen:
            seen.add(norm_sym)
            symptoms.append(norm_sym[:80])

    return NormalizedComplaintResult(
        original_language=raw_lang.strip().lower()[:20],
        normalized_title=raw_title.strip()[:200],
        normalized_description=raw_desc.strip()[:4000],
        area=area,
        component=component,
        issue_type=issue_type,
        symptoms=tuple(symptoms[:15]),
    )


class GeminiComplaintNormalizerProvider:
    """Gemini Interactions API normalizer using httpx (same contract as Vision AI)."""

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

    async def normalize_complaint(
        self,
        *,
        title: str,
        description: str,
        category: ComplaintCategory,
        language_hint: str | None,
    ) -> NormalizedComplaintResult:
        prompt = _build_normalization_prompt(
            title=title,
            description=description,
            category=category,
            language_hint=language_hint,
        )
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
            logger.warning(
                "Gemini complaint normalization timed out (model=%s)",
                self._model,
            )
            raise AITimeoutError("Complaint normalization timed out.") from exc
        except httpx.HTTPError as exc:
            logger.error(
                "Gemini complaint normalization HTTP error: %s",
                type(exc).__name__,
            )
            raise AIProviderError(
                "Unable to reach the complaint normalization service."
            ) from exc

        if response.status_code != 200:
            logger.error(
                "Gemini complaint normalization returned status=%s model=%s",
                response.status_code,
                self._model,
            )
            raise AIProviderError(
                "Complaint normalization service returned an error."
            )

        try:
            response_data = response.json()
        except ValueError as exc:
            raise AIMalformedOutputError(
                "Complaint normalizer returned a non-JSON HTTP response."
            ) from exc

        if not isinstance(response_data, dict):
            raise AIMalformedOutputError(
                "Complaint normalizer returned an unexpected payload type."
            )

        model_text = _extract_model_output_text(response_data)
        return _parse_normalization_json(model_text)
