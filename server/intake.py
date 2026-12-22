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


class IntakeFailed(Exception):
    """The model refused or returned nothing parseable."""


def instructions(today: Optional[date] = None) -> str:
    return INTAKE_INSTRUCTIONS.replace("{today}", (today or date.today()).isoformat())


async def run_intake(client: AsyncOpenAI, model: str, prompt: str) -> Intake:
    response = await client.responses.parse(
        model=model,
        instructions=instructions(),
        input=prompt,
        text_format=Intake,
    )
    if response.output_parsed is None:
        raise IntakeFailed("no parsed output")
    return response.output_parsed
