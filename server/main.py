"""Figures web server: serves the figures/ page and runs the agent's intake step.

The OpenAI API key stays on this server. This server never runs code that an AI
generates; code execution belongs in a separate, isolated service.

Set FIGURES_FAKE_AGENT=1 to answer with canned results instead of calling OpenAI.
Set FIGURES_ACCESS_CODE to require that code (in the X-Access-Code header) on /api/chat.
"""

import hmac
import json
import logging
import os
import sys
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, PlainTextResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from limits import parse
from limits.storage import MemoryStorage
from limits.strategies import MovingWindowRateLimiter
from openai import AsyncOpenAI
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address

from examples import featured_examples, load_example
from fake_agent import fake_intake
from intake import IntakeFailed, run_intake
from report import IntakeMismatch, to_response

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("figures")

MAX_PROMPT_CHARS = 2000
MAX_BODY_BYTES = 10 * 1024
# Per visitor IP, on /api/chat. Requests with a wrong access code count too,
# which also slows anyone guessing the code.
API_RATE_LIMIT = "10/minute;100/day"
# Across all visitors: prompts that passed the access code and may reach OpenAI.
TOTAL_DAILY_LIMIT = parse("500/day")
AI_FAILED = {"error": "The AI service failed. Try again."}
DAILY_LIMIT_REACHED = {"error": "Figures has reached its limit for today. Try again tomorrow."}
ACCESS_CODE_HEADER = "X-Access-Code"

FIGURES_DIR = Path(__file__).resolve().parent.parent / "figures"


def _required_env(*names: str) -> dict:
    values = {name: os.environ.get(name, "").strip() for name in names}
    missing = [name for name, value in values.items() if not value]
    if missing:
        sys.exit(
            "Missing required environment variable(s): "
            + ", ".join(missing)
            + ". Locally, copy server/.env.example to server/.env, fill it in and run "
            "uvicorn with --env-file .env. On Render, set them in the Environment tab."
        )
    return values


FAKE_AGENT = os.environ.get("FIGURES_FAKE_AGENT", "").strip() == "1"

if FAKE_AGENT:
    logger.warning("FIGURES_FAKE_AGENT=1: answering with canned results, not OpenAI.")
    OPENAI_MODEL = client = None
else:
    _env = _required_env("OPENAI_API_KEY", "OPENAI_MODEL")
    OPENAI_MODEL = _env["OPENAI_MODEL"]
    client = AsyncOpenAI(api_key=_env["OPENAI_API_KEY"], timeout=60.0)
    del _env

ACCESS_CODE = os.environ.get("FIGURES_ACCESS_CODE", "").strip()
if not ACCESS_CODE and not FAKE_AGENT:
    logger.warning("FIGURES_ACCESS_CODE is not set: anyone can send prompts to OpenAI.")

if not (FIGURES_DIR / "index.html").is_file():
    sys.exit(f"Cannot find the web page at {FIGURES_DIR / 'index.html'}.")


class BodySizeLimitMiddleware:
    """Rejects request bodies larger than max_bytes with a JSON 413.

    Checks Content-Length up front and also counts the bytes actually received,
    so chunked bodies without a Content-Length are limited too.
    """

    class _TooLarge(Exception):
        pass

    def __init__(self, app, max_bytes: int):
        self.app = app
        self.max_bytes = max_bytes

    async def _reject(self, send, status: int, message: str):
        body = json.dumps({"error": message}).encode()
        await send({
            "type": "http.response.start",
            "status": status,
            "headers": [
                (b"content-type", b"application/json"),
                (b"content-length", str(len(body)).encode()),
            ],
        })
        await send({"type": "http.response.body", "body": body})

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        for name, value in scope["headers"]:
            if name == b"content-length":
                try:
                    declared = int(value)
                except ValueError:
                    await self._reject(send, 400, "Invalid Content-Length.")
                    return
                if declared > self.max_bytes:
                    await self._reject(send, 413, "The request is too large.")
                    return

        received = 0
        response_started = False

        async def limited_receive():
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > self.max_bytes:
                    raise self._TooLarge()
            return message

        async def tracking_send(message):
            nonlocal response_started
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        try:
            await self.app(scope, limited_receive, tracking_send)
        except self._TooLarge:
            if not response_started:
                await self._reject(send, 413, "The request is too large.")


# Uvicorn runs with --proxy-headers on Render, so request.client.host (which
# get_remote_address reads) is the client IP from X-Forwarded-For, not Render's proxy.
limiter = Limiter(key_func=get_remote_address)
api_limit = limiter.shared_limit(API_RATE_LIMIT, scope="api")

# Kept in memory like the limiter above, so a restart or redeploy resets it.
# The OpenAI project's budget is the hard cap; this keeps one bad day small.
total_limiter = MovingWindowRateLimiter(MemoryStorage())


def access_denied(request: Request):
    """A 401 response when an access code is required and the request lacks the right one, else None."""
    if not ACCESS_CODE:
        return None
    given = request.headers.get(ACCESS_CODE_HEADER, "").strip()
    if not given:
        return JSONResponse({"error": "Enter the access code to send prompts."}, status_code=401)
    if not hmac.compare_digest(given.encode(), ACCESS_CODE.encode()):
        return JSONResponse({"error": "That access code is not right."}, status_code=401)
    return None

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.state.limiter = limiter
app.add_middleware(BodySizeLimitMiddleware, max_bytes=MAX_BODY_BYTES)


@app.exception_handler(RateLimitExceeded)
async def rate_limit_exceeded(request: Request, exc: RateLimitExceeded):
    window = exc.limit.limit.get_expiry()
    wait = "a minute" if window <= 60 else "until tomorrow"
    return JSONResponse(
        {"error": f"Too many requests. Wait {wait} and try again."},
        status_code=429,
        headers={"Retry-After": str(min(window, 3600))},
    )


@app.post("/api/chat")
@api_limit
async def chat(request: Request):
    denied = access_denied(request)
    if denied:
        return denied

    try:
        data = await request.json()
    except ValueError:
        return JSONResponse({"error": "Send JSON like {\"prompt\": \"...\"}."}, status_code=400)

    prompt = data.get("prompt") if isinstance(data, dict) else None
    if not isinstance(prompt, str):
        return JSONResponse({"error": "\"prompt\" must be a string."}, status_code=400)

    prompt = prompt.strip()[:MAX_PROMPT_CHARS]
    if not prompt:
        return JSONResponse({"error": "The prompt is empty."}, status_code=400)

    if not total_limiter.hit(TOTAL_DAILY_LIMIT, "chat"):
        logger.warning("Total daily limit reached: refusing prompts until it resets.")
        return JSONResponse(DAILY_LIMIT_REACHED, status_code=429, headers={"Retry-After": "3600"})

    if FAKE_AGENT:
        return to_response(fake_intake(prompt))

    try:
        intake = await run_intake(client, OPENAI_MODEL, prompt)
        return to_response(intake)
    except (IntakeFailed, IntakeMismatch) as exc:
        logger.warning("Intake returned an unusable result: %s", exc)
        return JSONResponse(AI_FAILED, status_code=502)
    except Exception:
        logger.exception("OpenAI request failed")
        return JSONResponse(AI_FAILED, status_code=502)


@app.get("/api/examples")
async def examples_index():
    """The top saved examples by example_score, for the page to list. Never calls OpenAI."""
    return {"examples": [
        {"id": ex.id, "prompt": ex.prompt, "score": ex.intake.example_score}
        for ex in featured_examples()
    ]}


@app.get("/api/examples/{example_id}")
async def example_detail(example_id: str):
    """A saved example in the same shape /api/chat returns, plus its prompt."""
    try:
        example = load_example(example_id)
    except ValueError:
        logger.exception("Example %s is not valid", example_id)
        return JSONResponse({"error": "This example is damaged."}, status_code=500)
    if example is None:
        return JSONResponse({"error": "No such example."}, status_code=404)
    try:
        body = to_response(example.intake)
    except IntakeMismatch:
        logger.exception("Example %s cannot be shown", example_id)
        return JSONResponse({"error": "This example is damaged."}, status_code=500)
    return {"prompt": example.prompt, **body}


@app.get("/healthz", response_class=PlainTextResponse)
async def healthz():
    return "ok"


@app.get("/")
async def root():
    return RedirectResponse("/figures/")


class RevalidatingStaticFiles(StaticFiles):
    """StaticFiles that tells browsers to check with the server before reusing a cached file.

    Without Cache-Control, browsers guess how long a file stays fresh from its age, so
    an edited logo or script can stay stale for hours. no-cache still lets them reuse
    the cached copy; unchanged files cost a 304 with no body.
    """

    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        response.headers["Cache-Control"] = "no-cache"
        return response


app.mount("/figures", RevalidatingStaticFiles(directory=FIGURES_DIR, html=True), name="figures")
