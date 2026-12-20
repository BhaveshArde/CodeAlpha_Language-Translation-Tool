# AI Translator App

A full-stack language translator built with **FastAPI**, **MyMemory API**, and **HTML/CSS/JavaScript**.

## Features
- Source & target language dropdowns loaded from `/languages`
- Live translation via FastAPI `/translate` endpoint
- Language swap (`⇄`), character counter (`0 / 500`), copy to clipboard, and text-to-speech

## Run Locally
1. Activate virtual environment: `.\venv\Scripts\Activate.ps1`
2. Install dependencies: `pip install -r requirements.txt`
3. Start server: `python -m uvicorn main:app --reload`
4. Open `http://127.0.0.1:8000`