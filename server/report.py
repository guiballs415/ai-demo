"""Schemas for the intake step and the report the frontend renders.

The models double as OpenAI structured-output formats, so every field is
required; optional values are nullable instead of having defaults.
"""

from typing import Literal, Optional

from pydantic import BaseModel, Field

REPORT_VERSION = 1

Intent = Literal["illustrate", "question", "unclear", "out_of_scope"]
FigureKind = Literal["table", "chart", "map", "diagram"]


class PlannedFigure(BaseModel):
    kind: FigureKind
    purpose: str = Field(description="What the figure will show, specific enough to picture it.")


class Assumption(BaseModel):
    about: str = Field(description="The aspect assumed, in a few words, e.g. 'Time range'.")
    assumption: str = Field(description="The value or choice assumed.")
    reason: str = Field(description="Why this is a sensible default, in one short sentence.")


class Prologue(BaseModel):
    title: str = Field(description="A short report title.")
    restatement: str = Field(description="The request as the agent understands it, in one or two sentences.")
    approach: list[str] = Field(description="Two to five plain-language steps the agent intends to take.")
    figures: list[PlannedFigure] = Field(description="The figures the report will contain, in order.")
    assumptions: list[Assumption] = Field(description="Every choice the prompt did not settle.")
    likely_sources: list[str] = Field(description="Data sources the agent expects to use.")


class Intake(BaseModel):
    intent: Intent
    reply: Optional[str] = Field(description="Plain-text answer. Null when intent is illustrate.")
    prologue: Optional[Prologue] = Field(description="The report prologue. Null unless intent is illustrate.")
    # Last, so the model scores after it has planned the figures.
    example_score: int = Field(description="0-10: how good this prompt is as a featured example (see Example score).")
    example_score_reason: str = Field(description="One sentence naming the strongest and weakest criterion.")


EXAMPLE_SCORE_MAX = 10


def clamp_score(score: int) -> int:
    """Keeps a model-given score in 0-10; the strict schema cannot enforce a range."""
    return max(0, min(EXAMPLE_SCORE_MAX, score))


class IntakeMismatch(ValueError):
    """The model's intent does not agree with the fields it filled in."""


def to_response(intake: Intake) -> dict:
    """Turns an intake result into the JSON body /api/chat sends to the page."""
    if intake.intent == "illustrate":
        if intake.prologue is None:
            raise IntakeMismatch("illustrate without a prologue")
        return {
            "type": "report",
            "report": {
                "version": REPORT_VERSION,
                "intent": intake.intent,
                "prologue": intake.prologue.model_dump(),
                "plan": None,
                "sections": None,
                "sources": None,
            },
        }
    if not intake.reply:
        raise IntakeMismatch(f"{intake.intent} without a reply")
    return {"type": "message", "intent": intake.intent, "text": intake.reply}
