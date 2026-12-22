"""Runs one prompt through the intake step (one OpenAI call) and saves the
result as server/examples/<id>.json, so the page can replay it for free.

    cd server && .venv/bin/python capture_example.py --id g7-inflation "How has inflation changed across the G7 since 2015?"

Uses OPENAI_API_KEY and OPENAI_MODEL from server/.env. Refuses to replace an
existing example unless --force is given.
"""

import argparse
import asyncio
import os
import sys
from datetime import date, datetime, timezone
from pathlib import Path

from dotenv import load_dotenv
from openai import AsyncOpenAI

from examples import SCHEMA_VERSION, CaptureInfo, Example, Usage, instructions_hash, save_example, example_path
from intake import instructions, request_intake
from report import to_response

SERVER_DIR = Path(__file__).resolve().parent


async def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--id", required=True, help="file name for the example: lowercase letters, digits and hyphens")
    parser.add_argument("--force", action="store_true", help="replace an existing example with this id")
    parser.add_argument("prompt")
    args = parser.parse_args()

    # Check the id before spending a call.
    path = example_path(args.id)
    if path is None:
        sys.exit(f"Invalid id {args.id!r}: use lowercase letters, digits and hyphens.")
    if path.exists() and not args.force:
        sys.exit(f"{path} exists. Pass --force to replace it.")

    load_dotenv(SERVER_DIR / ".env")
    model = os.environ.get("OPENAI_MODEL", "").strip()
    if not model or not os.environ.get("OPENAI_API_KEY", "").strip():
        sys.exit("Set OPENAI_API_KEY and OPENAI_MODEL in server/.env.")

    today = date.today()
    instructions_text = instructions(today)
    prompt = args.prompt.strip()
    response = await request_intake(AsyncOpenAI(timeout=60.0), model, prompt, instructions_text)
    intake = response.output_parsed
    to_response(intake)  # refuse to save a result the page could not show

    usage = response.usage
    example = Example(
        schema_version=SCHEMA_VERSION,
        id=args.id,
        prompt=prompt,
        capture=CaptureInfo(
            captured_at=datetime.now(timezone.utc).replace(microsecond=0),
            model=response.model,
            openai_response_id=response.id,
            instructions_sha256=instructions_hash(instructions_text),
            instructions_date=today.isoformat(),
            usage=Usage(input_tokens=usage.input_tokens, output_tokens=usage.output_tokens) if usage else None,
        ),
        intake=intake,
    )
    saved = save_example(example, overwrite=args.force)
    tokens = f"{usage.input_tokens} in, {usage.output_tokens} out" if usage else "usage unknown"
    print(f"Saved {saved.relative_to(SERVER_DIR)}: intent {intake.intent}, "
          f"score {intake.example_score} ({intake.example_score_reason}), {tokens}")
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
