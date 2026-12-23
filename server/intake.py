"""The intake step: decides what a prompt is asking for and, for an analysis
request, writes the report prologue (approach, planned figures, assumptions).
"""

from datetime import date
from pathlib import Path
from typing import Optional

from openai import AsyncOpenAI

from report import Intake

PROMPT_PATH = Path(__file__).resolve().parent / "prompts" / "intake.md"
INTAKE_INSTRUCTIONS = PROMPT_PATH.read_text(encoding="utf-8")

# Ceiling on what one call can cost. It counts reasoning tokens too. The saved
# examples used 600-1,200, so this leaves room without allowing a runaway answer.
MAX_OUTPUT_TOKENS = 4000


class IntakeFailed(Exception):
    """The model refused or returned nothing parseable."""


def instructions(today: Optional[date] = None) -> str:
    return INTAKE_INSTRUCTIONS.replace("{today}", (today or date.today()).isoformat())


async def request_intake(client: AsyncOpenAI, model: str, prompt: str, instructions_text: str):
    """Calls the model and returns the whole parsed response, for callers that
    also need its id and token usage (see capture_example.py)."""
    response = await client.responses.parse(
        model=model,
        instructions=instructions_text,
        input=prompt,
        text_format=Intake,
        max_output_tokens=MAX_OUTPUT_TOKENS,
    )
    if response.output_parsed is None:
        raise IntakeFailed("no parsed output")
    return response


async def run_intake(client: AsyncOpenAI, model: str, prompt: str) -> Intake:
    return (await request_intake(client, model, prompt, instructions())).output_parsed
