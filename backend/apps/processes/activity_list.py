"""
The TO-BE activities of a process as the Process Data Bank lists them: plain text, one step per line, optionally under headings.

    A. Requirement and take-off          ← a heading: a line without a number, when the others have one
    1. Receive the request
    2. Check it against the plan

The text itself is kept as it was written. To show it or to start the detailing, ``tidy`` reads the spellings people use in Excel
(bullets, “5.Text”, steps on one line with semicolons) as numbered lines without changing a word, and ``outline`` groups them.
"""

from __future__ import annotations

import re

_NUMBER = re.compile(r"^(\d{1,3})\s*[.)\-]\s*(?=\D)")
_BULLET = re.compile(r"^[•▪●·\-–—*]\s*")
_HEADING = re.compile(r"^(?:[A-Z][.)]\s+\S|Sub-?process\s+\d+\s*:)", re.IGNORECASE)
_INLINE_HEADING = re.compile(r"(?<=\S)(?=Sub-process\s+\d+\s*:)")
_LABEL = re.compile(r"^(?:[A-Z][.)]|Sub-?process\s+\d+\s*:)\s*")
_INLINE_NUMBER = re.compile(r"(?<=\S)[;.]?\s*(?<!\d)(?=(\d{1,2})\.(?:\s*\.)?\s+[A-Z])")
_INVISIBLE = re.compile("[\u200b\u200c\u200d\ufeff]")


def _is_heading(line: str) -> bool:
    return bool(_HEADING.match(line)) and not line[0].islower()


def _inline(line: str) -> list[str]:
    """Steps written on one line, “Verify the equipment; 2. Check the status3. …”: a line for each, when the numbers follow on."""
    given = _NUMBER.match(line)
    first = int(given[1]) if given else 1
    marks = [m for m in _INLINE_NUMBER.finditer(line) if not given or m.end() > given.end()]
    if len(marks) < 2 or [int(m[1]) for m in marks] != list(range(first + 1, first + 1 + len(marks))):
        return [line]
    cuts = [(0, marks[0].start())] + [(m.end(), n.start() if n else len(line)) for m, n in zip(marks, [*marks[1:], None], strict=True)]
    parts = [re.sub(r"^(\d+\.)\s*\.\s+", r"\1 ", line[a:b].strip()) for a, b in cuts]
    return parts if given else [f"{first}. {parts[0]}", *parts[1:]]


def tidy(text: str) -> str:
    raw = _INVISIBLE.sub("", str(text or "")).replace("\u00a0", " ").replace("\r", "")
    lines = [" ".join(x.split()) for x in _INLINE_HEADING.sub("\n", raw).split("\n")]
    lines = [re.sub(r"^\.\s+", "", x) for line in lines for x in _inline(line) if x and x not in ".-•"]
    if lines and not any(_NUMBER.match(x) or _BULLET.match(x) for x in lines):
        lines = [part.strip() for x in lines for part in ([x] if _is_heading(x) else x.split(";")) if part.strip()]
        plain_steps = True  # no line has a number: every line is a step
    else:
        plain_steps = False
    out: list[str] = []
    last = 0
    for i, line in enumerate(lines):
        if m := _NUMBER.match(line):
            last = int(m.group(1))
            out.append(f"{last}. {re.sub(rf'^\s*{last}[.)]\s+', '', line[m.end() :])}")  # “2. 2. Record …”
        elif _is_heading(line):
            out.append(line)
            if line[:3].lower() == "sub":  # the steps of a sub-process start at 1 again
                last = 0
        elif _BULLET.match(line) or plain_steps or i == 0:
            last += 1
            out.append(f"{last}. {_BULLET.sub('', line)}")
        elif out:  # the rest of the line above
            out[-1] = f"{out[-1]} {line}"
    return "\n".join(out)


def outline(text: str) -> list[dict]:
    """[{"title": heading or "", "from": number of the first step, "steps": [...]}] in the order of the text."""
    groups: list[dict] = []
    lines = [x.strip() for x in tidy(text).split("\n") if x.strip()]
    numbered = any(_NUMBER.match(x) for x in lines)
    for line in lines:
        m = _NUMBER.match(line)
        if numbered and not m:
            groups.append({"title": line, "from": 1, "steps": []})
            continue
        if not groups:
            groups.append({"title": "", "from": 1, "steps": []})
        if m and not groups[-1]["steps"]:
            groups[-1]["from"] = int(m.group(1))
        groups[-1]["steps"].append(line[m.end() :] if m else line)
    return [g for g in groups if g["title"] or g["steps"]]


def as_activities(text: str) -> list[dict]:
    """
    The list as L4 activities with L5 tasks: a heading is an activity and its steps are the tasks; without headings each step is
    an activity of its own.
    """
    groups = outline(text)
    if any(g["title"] for g in groups):
        return [
            {"name": _LABEL.sub("", g["title"]), "tasks": g["steps"]} if g["title"] else {"name": s, "tasks": []}
            for g in groups
            for s in ([None] if g["title"] else g["steps"])
        ]
    return [{"name": s, "tasks": []} for g in groups for s in g["steps"]]
