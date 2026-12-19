"""Indian phone number normalization, validation, and masking utilities."""

import re

_NON_DIGIT_RE = re.compile(r"[^\d+]")
_INDIAN_MOBILE_RE = re.compile(r"^[6-9]\d{9}$")


def normalize_indian_phone(raw_phone: str) -> str:
    """Validate and normalize an Indian mobile number to canonical E.164 (`+91XXXXXXXXXX`).

    Accepts formats such as:
    - `9876543210`
    - `09876543210`
    - `919876543210`
    - `+91 98765-43210`
    """
    if not raw_phone or not raw_phone.strip():
        raise ValueError("Phone number is required.")

    compact = _NON_DIGIT_RE.sub("", raw_phone.strip())
    if compact.startswith("+91"):
        national = compact[3:]
    elif compact.startswith("+"):
        raise ValueError("Only Indian mobile numbers (+91) are supported for invitations.")
    elif len(compact) == 12 and compact.startswith("91"):
        national = compact[2:]
    elif len(compact) == 11 and compact.startswith("0"):
        national = compact[1:]
    else:
        national = compact

    if not _INDIAN_MOBILE_RE.match(national):
        raise ValueError(
            "Enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9."
        )

    return f"+91{national}"


def mask_phone_number(phone: str) -> str:
    """Return a masked display string preserving country code and last 4 digits."""
    if len(phone) <= 4:
        return "****"
    prefix = "+91" if phone.startswith("+91") else ""
    last4 = phone[-4:]
    return f"{prefix}******{last4}"
