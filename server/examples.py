"""Saved example prompts: the model's intake output captured once and replayed
without calling OpenAI.

Each example is one JSON file in server/examples/, named <id>.json. The file
stores the model's structured output (Intake), not the /api/chat body: the body
is rebuilt with to_response() when served, so changing the page's response
format does not require recapturing. The request metadata (model, instructions
hash, date, tokens) says what produced it and when it is stale.

This module is the storage boundary: a storage service can replace it later
without changing the /api/examples endpoints.
"""

import hashlib
import json
import re
from datetime import datetime
from pathlib import Path
from typing import Optional

from pydantic import BaseModel, ValidationError

from report import Intake, clamp_score

EXAMPLES_DIR = Path(__file__).resolve().parent / "examples"
SCHEMA_VERSION = 1
FEATURED_COUNT = 10  # how many examples the page lists
ID_PATTERN = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")


class Usage(BaseModel):
    input_tokens: int
    output_tokens: int


class CaptureInfo(BaseModel):
    captured_at: datetime
    model: str
    openai_response_id: str
    instructions_sha256: str
    instructions_date: str  # the date substituted into the instructions
    usage: Optional[Usage]


class Example(BaseModel):
    schema_version: int
    id: str
    prompt: str
    capture: CaptureInfo
    intake: Intake


def instructions_hash(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def example_path(example_id: str) -> Optional[Path]:
    if not ID_PATTERN.match(example_id):
        return None
    return EXAMPLES_DIR / f"{example_id}.json"


def load_example(example_id: str) -> Optional[Example]:
    path = example_path(example_id)
    if path is None or not path.is_file():
        return None
    return Example.model_validate_json(path.read_text(encoding="utf-8"))


def list_examples() -> list[Example]:
    """All valid examples, sorted by id. Files that fail to parse are skipped."""
    examples = []
    for path in sorted(EXAMPLES_DIR.glob("*.json")):
        try:
            examples.append(Example.model_validate_json(path.read_text(encoding="utf-8")))
        except (ValidationError, ValueError):
            continue
    return examples


def featured_examples(count: int = FEATURED_COUNT) -> list[Example]:
    """The best examples for the page: highest example_score first, newest first on ties."""
    ranked = sorted(
        list_examples(),
        key=lambda ex: (clamp_score(ex.intake.example_score), ex.capture.captured_at),
        reverse=True,
    )
    return ranked[:count]


def save_example(example: Example, overwrite: bool = False) -> Path:
    path = example_path(example.id)
    if path is None:
        raise ValueError(f"Invalid example id {example.id!r}: use lowercase letters, digits and hyphens.")
    if path.exists() and not overwrite:
        raise FileExistsError(f"{path} exists. Pass --force to replace it.")
    EXAMPLES_DIR.mkdir(exist_ok=True)
    data = example.model_dump(mode="json")
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return path
