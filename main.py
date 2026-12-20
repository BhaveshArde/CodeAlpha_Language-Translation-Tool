from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

from fastapi import FastAPI, HTTPException, Request  # noqa: E402
from fastapi.responses import HTMLResponse  # noqa: E402
from fastapi.staticfiles import StaticFiles  # noqa: E402
from fastapi.templating import Jinja2Templates  # noqa: E402
from pydantic import BaseModel, ConfigDict, Field  # noqa: E402

from translator import (  # noqa: E402
    MAX_TEXT_LENGTH,
    PROVIDER_NAME,
    SUPPORTED_LANGUAGES,
    TranslationError,
    translate_text,
)

STATIC_DIR = BASE_DIR / "static"
TEMPLATES_DIR = BASE_DIR / "templates"

app = FastAPI(title="AI Translator App")
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
templates = Jinja2Templates(directory=TEMPLATES_DIR)


class TranslateRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    text: str = Field(..., min_length=1, max_length=MAX_TEXT_LENGTH)
    source_lang: str = Field(default="auto", min_length=2, max_length=10)
    target_lang: str = Field(..., min_length=2, max_length=10)


class TranslateResponse(BaseModel):
    translated_text: str
    source_lang: str
    target_lang: str
    provider: str


@app.get("/", response_class=HTMLResponse)
def home(request: Request):
    return templates.TemplateResponse(
        request=request,
        name="index.html",
        context={"provider": PROVIDER_NAME, "max_length": MAX_TEXT_LENGTH},
    )


@app.get("/health")
def health():
    return {"status": "ok", "provider": PROVIDER_NAME}


@app.get("/languages")
def list_languages():
    return {
        "max_length": MAX_TEXT_LENGTH,
        "languages": [{"code": k, "name": v} for k, v in SUPPORTED_LANGUAGES.items()],
    }


@app.post("/translate", response_model=TranslateResponse)
def translate_endpoint(payload: TranslateRequest):
    try:
        result = translate_text(payload.text, payload.source_lang, payload.target_lang)
    except TranslationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    return TranslateResponse(
        translated_text=result.translated_text,
        source_lang=result.source_lang,
        target_lang=result.target_lang,
        provider=result.provider,
    )