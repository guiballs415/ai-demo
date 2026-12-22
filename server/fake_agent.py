"""Canned intake results for building the UI without calling OpenAI.

Enabled by FIGURES_FAKE_AGENT=1. The first character of the prompt picks the intent:
  ?  question      !  unclear      ~  out of scope      anything else  illustrate
"""

from report import Assumption, Intake, PlannedFigure, Prologue

_REPLIES = {
    "question": (
        "Figures answers analytical questions with tables, charts, maps and diagrams. "
        "Describe what you want to understand, for example \"How has inflation changed "
        "across the G7 since 2015?\", and it will say what it plans to show and what it assumed."
    ),
    "unclear": (
        "I can't tell what to analyze from that. Try naming a subject, a place and a period, "
        "for example \"Compare unemployment in Spain and Italy since 2010\" or "
        "\"Map renewable electricity share by EU country\"."
    ),
    "out_of_scope": (
        "That isn't something Figures does. It answers analytical questions with tables, "
        "charts, maps and diagrams built from public data."
    ),
}

_PREFIXES = {"?": "question", "!": "unclear", "~": "out_of_scope"}


def fake_intake(prompt: str) -> Intake:
    intent = _PREFIXES.get(prompt[:1])
    if intent:
        return Intake(intent=intent, reply=_REPLIES[intent], prologue=None,
                      example_score=0, example_score_reason="Not an illustrated analysis.")

    return Intake(
        intent="illustrate",
        reply=None,
        prologue=Prologue(
            title="Inflation across the G7, 2015–2025",
            restatement=(
                f"You asked: \"{prompt}\". This sample prologue compares annual consumer price "
                "inflation across the G7 over the last decade (fake agent, no model was called)."
            ),
            approach=[
                "Fetch annual CPI inflation for the G7 countries from the IMF World Economic Outlook.",
                "Align the series to calendar years 2015–2025 and flag projected values.",
                "Compute each country's average and peak inflation over the period.",
                "Chart the series over time and tabulate averages and peaks.",
            ],
            figures=[
                PlannedFigure(kind="chart", purpose="Line chart of annual CPI inflation (%) for each G7 country, 2015–2025."),
                PlannedFigure(kind="table", purpose="Average and peak inflation by country, with the peak year."),
                PlannedFigure(kind="map", purpose="Map of the G7 shaded by 2025 inflation."),
            ],
            assumptions=[
                Assumption(about="Countries", assumption="The G7", reason="No countries were named; the G7 is a common comparison set."),
                Assumption(about="Time range", assumption="2015–2025, annual", reason="No period was given; the latest decade is a standard default."),
                Assumption(about="Measure", assumption="Year-on-year change in the consumer price index", reason="The most widely reported inflation measure."),
            ],
            likely_sources=["IMF World Economic Outlook", "OECD Main Economic Indicators"],
        ),
        example_score=7,
        example_score_reason="Important and very visual, but a familiar question.",
    )
