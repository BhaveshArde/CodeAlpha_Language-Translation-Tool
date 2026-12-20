import html
import os
from dataclasses import dataclass
import requests

MYMEMORY_URL = "https://api.mymemory.translated.net/get"
MAX_TEXT_LENGTH = 500
PROVIDER_NAME = "mymemory"

SUPPORTED_LANGUAGES: dict[str, str] = {
    "auto": "Auto-Detect",
    "en": "English",
    "hi": "Hindi",
    "mr": "Marathi",
    "es": "Spanish",
    "fr": "French",
    "de": "German",
    "ja": "Japanese",
    "ko": "Korean",
    "ar": "Arabic",
    "pt": "Portuguese",
}

_session = requests.Session()


class TranslationError(Exception):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


@dataclass(frozen=True)
class TranslationResult:
    translated_text: str
    source_lang: str
    target_lang: str
    provider: str = PROVIDER_NAME


def validate_languages(source_lang: str, target_lang: str) -> tuple[str, str]:
    src = source_lang.strip().lower()
    tgt = target_lang.strip().lower()

    if src not in SUPPORTED_LANGUAGES:
        raise TranslationError(f"Unsupported source language: '{source_lang}'", 400)
    if tgt not in SUPPORTED_LANGUAGES or tgt == "auto":
        raise TranslationError(f"Unsupported target language: '{target_lang}'", 400)
    return src, tgt


def translate_text(
    text: str,
    source_lang: str,
    target_lang: str,
    timeout_seconds: float = 10.0,
) -> TranslationResult:
    cleaned = text.strip()
    if not cleaned:
        raise TranslationError("Text to translate cannot be empty.", 400)
    if len(cleaned) > MAX_TEXT_LENGTH:
        raise TranslationError(f"Text exceeds {MAX_TEXT_LENGTH}-character limit.", 400)

    src, tgt = validate_languages(source_lang, target_lang)
    if src == tgt:
        return TranslationResult(cleaned, src, tgt, provider="passthrough")

    api_source = "autodetect" if src == "auto" else src
    params: dict[str, str] = {"q": cleaned, "langpair": f"{api_source}|{tgt}"}

    email = os.getenv("MYMEMORY_EMAIL", "").strip()
    if email:
        params["de"] = email

    try:
        response = _session.get(MYMEMORY_URL, params=params, timeout=timeout_seconds)
        if response.status_code == 429:
            raise TranslationError("Translation rate limit reached. Try again later.", 429)
        response.raise_for_status()
        payload = response.json()
    except requests.Timeout as exc:
        raise TranslationError("Translation provider timed out.", 504) from exc
    except requests.RequestException as exc:
        raise TranslationError("Failed to reach translation service.", 502) from exc
    except ValueError as exc:
        raise TranslationError("Invalid response from translation service.", 502) from exc

    status_code = str(payload.get("responseStatus", ""))
    details = str(payload.get("responseDetails", "")).upper()
    if status_code == "429" or ("MYMEMORY WARNING" in details and "LIMIT" in details):
        raise TranslationError("Translation rate limit reached. Try again later.", 429)
    if status_code and status_code != "200":
        msg = payload.get("responseDetails") or "Translation service returned an error."
        raise TranslationError(str(msg), 502)

    data = payload.get("responseData") or {}
    raw_translated = data.get("translatedText")
    if not isinstance(raw_translated, str) or not raw_translated.strip():
        raise TranslationError("Translation service returned empty output.", 502)

    detected = data.get("detectedLanguage")
    source_out = src
    if isinstance(detected, str) and detected.strip():
        short_code = detected.strip().lower().split("-")[0]
        source_out = short_code if short_code in SUPPORTED_LANGUAGES else detected.strip().lower()

    return TranslationResult(
        translated_text=html.unescape(raw_translated),
        source_lang=source_out,
        target_lang=tgt,
    )