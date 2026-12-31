"""
Process prioritization — the "Scoring Criteria" sheet of the process profile template.

Ten criteria are scored 1–5 (higher is better / easier). The weighted prioritization score is

    Σ(score × weight) / (5 × Σ weight)       (weights add up to 1.00, so the result is a percentage)

Processes are ranked by the score (highest first); ties are broken by Business / Strategic Impact, then Financial
Impact. The final score exists once all ten criteria are scored. Before that the score *so far* counts the criteria that are
scored; the others add nothing yet, so it grows towards the final score.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Criterion:
    key: str
    label: str
    weight: float
    levels: tuple[str, str, str, str, str]
    guidance: str


CRITERIA: tuple[Criterion, ...] = (
    Criterion(
        "business_impact",
        "Business / Strategic Impact",
        0.15,
        ("Minimal", "Low", "Moderate", "High", "Critical"),
        "Contribution to strategic objectives, project delivery, customer outcomes.",
    ),
    Criterion(
        "financial_impact",
        "Financial Impact",
        0.15,
        ("Negligible", "Low", "Moderate", "High", "Very High"),
        "Cost reduction, revenue protection, cash-flow impact, leakage prevention.",
    ),
    Criterion(
        "control_compliance",
        "Control and Compliance",
        0.10,
        ("Minimal", "Low", "Medium", "High", "Critical"),
        "Financial, contractual, regulatory, audit, segregation-of-duty exposure.",
    ),
    Criterion(
        "frequency",
        "Frequency",
        0.06,
        ("Negligible", "Low", "Moderate", "High", "Very High"),
        "How often the process runs per period and entity (Daily 5 · Weekly 4 · Monthly 3 · Quarterly 2 · Semi-annual / Annual 1).",
    ),
    Criterion(
        "volume",
        "Transaction Volume",
        0.09,
        ("Rare", "Low", "Medium", "High", "Very High"),
        "How many records or cases it handles per run.",
    ),
    Criterion(
        "manual_effort",
        "Manual Effort",
        0.10,
        ("Very Low", "Low", "Medium", "High", "Very High"),
        "FTE, people-hours, spreadsheets, re-keying, repetitive work.",
    ),
    Criterion(
        "system_enablement",
        "System Enablement",
        0.15,
        ("Poor", "Limited", "Partial", "Good", "Excellent"),
        "Fit with standard Oracle Fusion, Unifier, Tekwin or existing integration capability.",
    ),
    Criterion(
        "automation_potential",
        "Automation Potential",
        0.10,
        ("Very Low", "Low", "Medium", "High", "Very High"),
        "Rule-based, digital inputs, stable process, repetitive decisions / tasks.",
    ),
    Criterion(
        "data_quality",
        "Data Availability / Quality",
        0.05,
        ("Poor", "Limited", "Adequate", "Good", "Excellent"),
        "Availability, ownership, quality, structure and accessibility of the required data.",
    ),
    Criterion(
        "integration_simplicity",
        "Integration Simplicity",
        0.05,
        ("Very Complex", "Complex", "Moderate", "Simple", "Very Simple"),
        "Ease of integrating systems / data. Higher = easier.",
    ),
)
KEYS = tuple(c.key for c in CRITERIA)
BY_KEY = {c.key: c for c in CRITERIA}
TOTAL_WEIGHT = round(sum(c.weight for c in CRITERIA), 4)
FREQUENCY_SCORE = {"Daily": 5, "Weekly": 4, "Monthly": 3, "Quarterly": 2, "Semi-annual": 1, "Annual": 1}


def clean(scores) -> dict[str, int]:
    """Keep only known criteria with whole scores 1–5."""
    out: dict[str, int] = {}
    if not isinstance(scores, dict):
        return out
    for key in KEYS:
        v = scores.get(key)
        if isinstance(v, bool):
            continue
        try:
            n = int(v)
        except TypeError, ValueError:
            continue
        if 1 <= n <= 5 and str(v).strip() in {str(n), f"{n}.0"}:
            out[key] = n
    return out


def errors(scores) -> list[str]:
    if scores in (None, ""):
        return []
    if not isinstance(scores, dict):
        return ["Send the scores as {criterion: 1–5}."]
    bad = [k for k in scores if k not in BY_KEY]
    if bad:
        return [f"Unknown criterion: {', '.join(bad)}."]
    good = clean(scores)
    wrong = [BY_KEY[k].label for k, v in scores.items() if v not in (None, "") and k not in good]
    return [f"Score 1 to 5: {', '.join(wrong)}."] if wrong else []


def priority(scores) -> dict:
    """
    {'percent': 82.4 | None, 'so_far': 82.4 | None, 'scored': 10, 'total': 10}: ``percent`` is the final score, ``so_far`` what the
    scored criteria give already (nothing without a single score).
    """
    s = clean(scores)
    so_far = round(100 * sum(s[c.key] * c.weight for c in CRITERIA if c.key in s) / (5 * TOTAL_WEIGHT), 1) if s else None
    return {"percent": so_far if len(s) == len(KEYS) else None, "so_far": so_far, "scored": len(s), "total": len(KEYS)}


def sort_key(scores) -> tuple:
    """Highest priority first; ties by Business / Strategic Impact, then Financial Impact."""
    s = clean(scores)
    p = priority(s)
    return (
        -(p["percent"] if p["percent"] is not None else -1),
        -(p["so_far"] or 0),
        -s.get("business_impact", 0),
        -s.get("financial_impact", 0),
    )


def catalogue() -> list[dict]:
    return [{"key": c.key, "label": c.label, "weight": c.weight, "levels": list(c.levels), "guidance": c.guidance} for c in CRITERIA]
