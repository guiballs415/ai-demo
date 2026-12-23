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

### Saved examples (one OpenAI call, then free)

Capture a prompt once:

```sh
.venv/bin/python capture_example.py --id plastic-waste "What happens to the plastic the world throws away?"
```

This saves the model's output and what produced it (model, instructions hash, date,
tokens) to `examples/<id>.json`. The server replays it with no OpenAI call, in fake
mode too:

- `GET /api/examples` lists `{id, prompt, score}` for the 10 saved examples with the
  highest `example_score` (the rubric in `prompts/intake.md`), newest first on ties.
- `GET /api/examples/<id>` returns the same body as `/api/chat`, plus `prompt`.

The file stores the model's output rather than the `/api/chat` body, so changing the
response format doesn't require recapturing. Recapture with `--force` after changing
`prompts/intake.md`; a different `instructions_sha256` shows an example is stale.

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

## Limits against spam and cost

- **Access code:** when `FIGURES_ACCESS_CODE` is set, `/api/chat` answers 401 unless the
  request's `X-Access-Code` header matches it. The page asks for the code on the first
  401 and remembers it in the browser. Examples and the page itself stay open.
  Leave it unset locally; the server logs a warning if it is unset in live mode.
- **Rate limits on `/api/chat`:** 10 a minute and 100 a day per visitor IP, and 500 a day
  across everyone. They are kept in memory, so a restart or redeploy resets them.
- **Output cap:** each OpenAI call is limited to `MAX_OUTPUT_TOKENS` in [intake.py](intake.py).
- The OpenAI project's monthly budget is the only hard cap.
