"""Reviewed static multilingual templates for WhatsApp invitation sharing."""

from urllib.parse import quote

SUPPORTED_INVITATION_LANGUAGES = ("en", "ta", "te", "hi", "ml")

_TEMPLATES: dict[str, str] = {
    "en": (
        "Hello {tenant_name}, you have been invited to join {property_name} "
        "({unit_label}) on PropMind AI. Please open this secure link to verify "
        "your phone number and activate your account (expires on {expiry_date}): {url}"
    ),
    "hi": (
        "नमस्ते {tenant_name}, आपको PropMind AI पर {property_name} ({unit_label}) "
        "के लिए आमंत्रित किया गया है। कृपया अपना फ़ोन नंबर सत्यापित करने और खाता "
        "सक्रिय करने के लिए इस सुरक्षित लिंक को खोलें (अंतिम तिथि: {expiry_date}): {url}"
    ),
    "ta": (
        "வணக்கம் {tenant_name}, PropMind AI இல் {property_name} ({unit_label}) "
        "வீட்டிற்கு நீங்கள் அழைக்கப்பட்டுள்ளீர்கள். உங்கள் தொலைபேசி எண்ணைச் "
        "சரிபார்த்து கணக்கைச் செயல்படுத்த இந்தப் பாதுகாப்பான இணைப்பைத் திறக்கவும் "
        "(காலாவதி தேதி: {expiry_date}): {url}"
    ),
    "te": (
        "నమస్కారం {tenant_name}, PropMind AI లో {property_name} ({unit_label}) "
        "కోసం మీకు ఆహ్వానం పంపబడింది. మీ ఫోన్ నంబర్‌ను ధృవీకరించి ఖాతాను సక్రియం "
        "చేయడానికి ఈ సురక్షిత లింక్‌ను తెరవండి (గడువు తేదీ: {expiry_date}): {url}"
    ),
    "ml": (
        "നമസ്കാരം {tenant_name}, PropMind AI-യിൽ {property_name} ({unit_label}) "
        "ലേക്ക് നിങ്ങളെ ക്ഷണിച്ചിരിക്കുന്നു. നിങ്ങളുടെ ഫോൺ നമ്പർ സ്ഥിരീകരിക്കാനും "
        "അക്കൗണ്ട് സജീവമാക്കാനും ഈ സുരക്ഷിത ലിങ്ക് തുറക്കുക "
        "(കാലാവധി: {expiry_date}): {url}"
    ),
}


def build_whatsapp_share_payload(
    *,
    tenant_name: str,
    tenant_phone: str,
    property_name: str,
    block_name: str | None,
    unit_number: str,
    preferred_language: str,
    invitation_url: str,
    expiry_date: str,
) -> tuple[str, str]:
    """Return `(message_text, wa_me_url)` using reviewed static templates.

    No live translation API or WhatsApp Business API call is performed here.
    """
    lang_code = preferred_language.strip().lower().split("-")[0]
    template = _TEMPLATES.get(lang_code, _TEMPLATES["en"])
    unit_label = f"{block_name}, Unit {unit_number}" if block_name else f"Unit {unit_number}"
    message = template.format(
        tenant_name=tenant_name,
        property_name=property_name,
        unit_label=unit_label,
        expiry_date=expiry_date,
        url=invitation_url,
    )
    digits = "".join(ch for ch in tenant_phone if ch.isdigit())
    wa_url = f"https://wa.me/{digits}?text={quote(message, safe='')}"
    return message, wa_url
