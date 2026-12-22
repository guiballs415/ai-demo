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

### Fake agent (no OpenAI calls)

To work on the UI without an API key or cost, run:

```sh
FIGURES_FAKE_AGENT=1 uvicorn main:app --reload
```

The first character of the prompt picks the canned result: `?` question, `!` unclear,
`~` out of scope, anything else a sample report prologue.

## What `/api/chat` returns

The intake step ([intake.py](intake.py), prompt in [prompts/intake.md](prompts/intake.md))
classifies the prompt and answers with one of:

```jsonc
{ "type": "message", "intent": "question" | "unclear" | "out_of_scope", "text": "..." }
{ "type": "report", "report": { "version": 1, "intent": "illustrate",
  "prologue": { "title", "restatement", "approach", "figures", "assumptions", "likely_sources" },
  "plan": null, "sections": null, "sources": null } }
```

Schemas are in [report.py](report.py). `plan`, `sections` and `sources` are placeholders
for later stages.

## Check the intake prompt

```sh
.venv/bin/python eval/run_intake.py           # all prompts in eval/intake_prompts.jsonl
.venv/bin/python eval/run_intake.py --quiet   # only mismatches and the summary
```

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
