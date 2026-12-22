"""Runs the labeled prompts in intake_prompts.jsonl through the intake step.

Prints each result, the prologue's planned figures and assumptions, and a
summary of intents that differ from the label. Calls OpenAI with the key and
model in server/.env.

    cd server && .venv/bin/python eval/run_intake.py [--only illustrate] [--quiet]
"""

import argparse
import asyncio
import json
import os
import sys
from pathlib import Path

SERVER_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SERVER_DIR))

from dotenv import load_dotenv  # noqa: E402
from openai import AsyncOpenAI  # noqa: E402

from intake import run_intake  # noqa: E402

PROMPTS = Path(__file__).resolve().parent / "intake_prompts.jsonl"
CONCURRENCY = 4


async def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", help="run only prompts labeled with this intent")
    parser.add_argument("--quiet", action="store_true", help="print only mismatches and the summary")
    args = parser.parse_args()

    load_dotenv(SERVER_DIR / ".env")
    model = os.environ.get("OPENAI_MODEL", "").strip()
    if not model or not os.environ.get("OPENAI_API_KEY", "").strip():
        sys.exit("Set OPENAI_API_KEY and OPENAI_MODEL in server/.env.")
    client = AsyncOpenAI(timeout=60.0)

    cases = [json.loads(line) for line in PROMPTS.read_text().splitlines() if line.strip()]
    if args.only:
        cases = [case for case in cases if case["intent"] == args.only]

    limit = asyncio.Semaphore(CONCURRENCY)

    async def run(case):
        async with limit:
            try:
                return case, await run_intake(client, model, case["prompt"]), None
            except Exception as exc:  # report and keep going
                return case, None, exc

    results = await asyncio.gather(*(run(case) for case in cases))

    mismatches = errors = 0
    for case, intake, exc in results:
        if exc is not None:
            errors += 1
            print(f"ERROR  {case['prompt']!r}: {exc}\n")
            continue
        ok = intake.intent == case["intent"]
        mismatches += not ok
        if args.quiet and ok:
            continue
        mark = "ok  " if ok else "MISS"
        print(f"{mark}  {case['prompt']!r}\n      expected {case['intent']}, got {intake.intent}"
              f"; example score {intake.example_score}: {intake.example_score_reason}")
        if intake.prologue:
            p = intake.prologue
            print(f"      title: {p.title}")
            for figure in p.figures:
                print(f"      [{figure.kind}] {figure.purpose}")
            for a in p.assumptions:
                print(f"      assume {a.about}: {a.assumption} ({a.reason})")
            print(f"      sources: {', '.join(p.likely_sources)}")
        elif intake.reply:
            print(f"      reply: {intake.reply}")
        print()

    print(f"{len(results)} prompts, {mismatches} intent mismatches, {errors} errors")
    return 1 if mismatches or errors else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
