# Figures server

A FastAPI app that serves the page in `../figures/` at `/figures/` and answers
`POST /api/chat` by calling OpenAI. The OpenAI API key stays on the server.
This server never runs code that an AI generates.

## Run locally

Create `server/.env` from `.env.example` and fill in your key and model. Never commit `.env`.

```sh
cd server && python -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt
uvicorn main:app --reload --env-file .env
```

Then open http://localhost:8000/figures/ (not the HTML file directly).

## Deploy to Render (Web Service from GitHub)

| Setting | Value |
| --- | --- |
| Runtime | Python |
| Root Directory | *(empty)* |
| Build Command | `pip install -r server/requirements.txt` |
| Start Command | `cd server && uvicorn main:app --host 0.0.0.0 --port $PORT --proxy-headers --forwarded-allow-ips="*"` |
| Health Check Path | `/healthz` |

Set `OPENAI_API_KEY` and `OPENAI_MODEL` in Render's **Environment** tab, never in the repo.
Also set `PYTHON_VERSION` there (for example `3.13`): with Root Directory empty, Render
looks for `.python-version` at the repo root, not in `server/`.
