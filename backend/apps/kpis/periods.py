"""
Periods of a calendar year: months, quarters, half-years and years.

A period is written ``2026-M03``, ``2026-Q1``, ``2026-H1`` or ``2026``. People may also type *Q1 2026*, *Mar 2026* or *2026-03*.
"""

from __future__ import annotations

import datetime as dt
import re
from dataclasses import dataclass

MONTH, QUARTER, HALF, YEAR = "month", "quarter", "half", "year"
MONTHS = {MONTH: 1, QUARTER: 3, HALF: 6, YEAR: 12}
LETTER = {MONTH: "M", QUARTER: "Q", HALF: "H"}
NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
FIRST_YEAR, LAST_YEAR = 2000, 2100
_KEY = re.compile(r"^(\d{4})(?:-([MQH])(\d{1,2}))?$")
_TYPED = [
    (re.compile(r"^([QH])\s*(\d)[\s/-]*(\d{4})$"), lambda m: f"{m[3]}-{m[1]}{m[2]}"),
    (re.compile(r"^(\d{4})[\s/-]*([QHM])\s*(\d{1,2})$"), lambda m: f"{m[1]}-{m[2]}{m[3]}"),
    (re.compile(r"^(\d{4})-(\d{1,2})$"), lambda m: f"{m[1]}-M{m[2]}"),
    (
        re.compile(r"^(" + "|".join(n.upper() for n in NAMES) + r")[A-Z]*[\s/-]*(\d{4})$"),
        lambda m: f"{m[2]}-M{[n.upper() for n in NAMES].index(m[1]) + 1}",
    ),
]


@dataclass(frozen=True, order=True)
class Period:
    by: str
    year: int
    number: int = 1  # 1–12, 1–4, 1–2 or 1

    @property
    def key(self) -> str:
        if self.by == YEAR:
            return str(self.year)
        return f"{self.year}-{LETTER[self.by]}{self.number:02d}" if self.by == MONTH else f"{self.year}-{LETTER[self.by]}{self.number}"

    @property
    def label(self) -> str:
        if self.by == YEAR:
            return str(self.year)
        return f"{NAMES[self.number - 1]} {self.year}" if self.by == MONTH else f"{LETTER[self.by]}{self.number} {self.year}"

    @property
    def index(self) -> int:
        return self.year * per_year(self.by) + self.number - 1

    def move(self, steps: int) -> Period:
        return at(self.by, self.index + steps)

    def parts(self, by: str) -> list[Period]:
        """The shorter (or same) periods inside this one; none when ``by`` is longer."""
        if MONTHS[by] > MONTHS[self.by]:
            return []
        n = MONTHS[self.by] // MONTHS[by]
        first = (self.number - 1) * n + 1
        return [Period(by, self.year, first + i) for i in range(n)]

    @property
    def end(self) -> dt.date:
        month = self.number * MONTHS[self.by]
        return dt.date(self.year + month // 12, month % 12 + 1, 1) - dt.timedelta(days=1)


def per_year(by: str) -> int:
    return 12 // MONTHS[by]


def at(by: str, index: int) -> Period:
    year, n = divmod(index, per_year(by))
    return Period(by, year, n + 1)


def of_date(by: str, day: dt.date) -> Period:
    return Period(by, day.year, (day.month - 1) // MONTHS[by] + 1)


def parse(text) -> Period | None:
    """The period a text stands for, or None."""
    t = str(text or "").strip().upper()
    if re.fullmatch(r"\d{4}\.0", t):  # a year that Excel kept as a number
        t = t[:4]
    for pattern, build in _TYPED:
        if m := pattern.match(t):
            t = build(m)
            break
    m = _KEY.match(t)
    if not m:
        return None
    year = int(m[1])
    by = {"M": MONTH, "Q": QUARTER, "H": HALF, None: YEAR}[m[2]]
    n = int(m[3] or 1)
    if not (FIRST_YEAR <= year <= LAST_YEAR and 1 <= n <= per_year(by)):
        return None
    return Period(by, year, n)


def span(first: Period, last: Period) -> list[Period]:
    return [at(first.by, i) for i in range(first.index, last.index + 1)]
