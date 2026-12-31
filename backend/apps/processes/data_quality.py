"""
Data quality check of a function, a sub-function or a process: is the data complete, are the TO-BE activities valid and do they belong
to the process, is anything there twice, do the parts agree with each other and with the model?

The check reads and reports; it changes nothing. Every result says what was found and where.

**Do the activities belong to the process?** Each step is compared, by its significant words, with the name of its process, its
sub-function, the other steps of the list and the other processes of the sub-function. A word counts more the rarer it is in the
library. A step that shares almost nothing with them, but clearly more with another sub-function, is marked *To check*. Short steps in
general words (“Record the outcome”) say nothing about where they belong and are marked *General*. This compares words, it does not
understand the work: a person decides.

**Do the parts fit together?** The same comparison is made between the process details (purpose, scope, trigger, outcome, KPIs) and
the TO-BE activities, and between the activities and tasks of the working model and the process. The *context match* of a process is
the share of the parts that fit among those that say something, averaged over steps, details, model activities and tasks. Empty parts
are not compared; the completeness checks name them. Two processes of one sub-function use the same words: details that were swapped
between such neighbours may not be found.
"""

from __future__ import annotations

import math
import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from functools import cached_property

from django.utils import timezone

from apps.core.config import code_rule, get_settings, word_list
from apps.core.models import ReferenceItem
from apps.hcm.models import BusinessUnit

from . import access, standard
from .activity_list import outline
from .list_model import _verbs
from .models import Activity, ProcessNode, Task, shown_code

HIGH, MEDIUM, LOW = "high", "medium", "low"
WEIGHT = {HIGH: 3, MEDIUM: 2, LOW: 1}
RELATED, GENERAL, CHECK = "related", "general", "check"
AREAS = ("Completeness", "Validity", "Relevance", "Uniqueness", "Consistency", "Integrity")
# id: (area, severity, what is checked)
CHECKS: dict[str, tuple[str, str, str]] = {
    "list": ("Completeness", HIGH, "The process has TO-BE activities"),
    "list_size": ("Completeness", MEDIUM, "The list has enough steps to describe the process, and not too many"),
    "profile": ("Completeness", MEDIUM, "The required fields of the process details are filled"),
    "location": ("Completeness", MEDIUM, "Onshore or offshore is stated"),
    "applicability": ("Completeness", MEDIUM, "Applicable entities and domains are stated"),
    "wording": ("Validity", LOW, "Every step starts with an action (verb + object)"),
    "one_step": ("Validity", LOW, "Every step is one piece of work, up to 40 words"),
    "numbering": ("Validity", LOW, "The steps are numbered in order, one step per line"),
    "spelling": ("Validity", LOW, "No likely typing errors"),
    "matched": ("Relevance", HIGH, "The activities describe the process they stand with"),
    "related": ("Relevance", HIGH, "Every step belongs to the area of the process"),
    "details": ("Relevance", HIGH, "The process details and the TO-BE activities describe the same work"),
    "model_fit": ("Relevance", MEDIUM, "The activities of the model belong to the process"),
    "tasks_fit": ("Relevance", MEDIUM, "The tasks belong to their activity and to the process"),
    "placed": ("Relevance", MEDIUM, "The process fits its sub-function"),
    "repeated": ("Uniqueness", MEDIUM, "No step is listed twice"),
    "same_list": ("Uniqueness", MEDIUM, "No other process has largely the same activities"),
    "same_name": ("Uniqueness", MEDIUM, "No other process has the same name"),
    "code": ("Consistency", HIGH, "The code follows the rule and matches its sub-function and function"),
    "job_family": ("Consistency", MEDIUM, "Job family and sub-job family are those of the sub-function"),
    "references": ("Consistency", MEDIUM, "Entities and domains exist in the reference data"),
    "links": ("Integrity", MEDIUM, "Previous and next processes are in use"),
    "model": ("Integrity", HIGH, "The working model covers every TO-BE step"),
}
MANY_WORDS = 40
FEW_STEPS = 3

_STOP = {
    "the",
    "a",
    "an",
    "and",
    "or",
    "of",
    "to",
    "in",
    "on",
    "for",
    "with",
    "by",
    "from",
    "at",
    "as",
    "is",
    "are",
    "be",
    "been",
    "it",
    "its",
    "this",
    "that",
    "these",
    "those",
    "per",
    "all",
    "any",
    "each",
    "every",
    "other",
    "into",
    "onto",
    "up",
    "out",
    "off",
    "if",
    "not",
    "no",
    "than",
    "then",
    "so",
    "before",
    "after",
    "until",
    "while",
    "where",
    "when",
    "which",
    "who",
    "whose",
    "their",
    "them",
    "they",
    "via",
    "within",
    "without",
    "against",
    "between",
    "across",
    "under",
    "over",
    "including",
    "include",
    "includes",
    "etc",
    "eg",
    "ie",
    "process",
    "activities",
    "activity",
    "based",
    "use",
    "using",
    "used",
    "new",
    "related",
    "relevant",
    "required",
    "require",
    "requirements",
    "requirement",
    "necessary",
    "applicable",
    "appropriate",
    "accordance",
}
_ACTIONS = {
    "prepare",
    "review",
    "check",
    "verify",
    "validate",
    "confirm",
    "approve",
    "obtain",
    "submit",
    "issue",
    "receive",
    "update",
    "maintain",
    "monitor",
    "track",
    "report",
    "record",
    "ensure",
    "coordinate",
    "define",
    "identify",
    "develop",
    "establish",
    "conduct",
    "perform",
    "manage",
    "support",
    "provide",
    "collect",
    "compile",
    "analyse",
    "analyze",
    "assess",
    "evaluate",
    "implement",
    "complete",
    "finalize",
    "create",
    "generate",
    "assign",
    "close",
    "follow",
    "communicate",
    "notify",
    "request",
    "select",
    "determine",
    "execute",
    "plan",
    "control",
    "resolve",
    "escalate",
    "document",
    "register",
    "archive",
    "release",
}
_ENDINGS = ("isation", "ization", "ations", "ation", "ments", "ment", "ings", "ing", "ied", "ies", "ers", "er", "ed", "es", "s", "al")


def _stem(word: str) -> str:
    for end in _ENDINGS:
        if word.endswith(end) and len(word) - len(end) >= 4:
            word = word[: -len(end)] + ("y" if end in ("ies", "ied") else "")
            break
    return word[:-1] if word.endswith("e") and len(word) > 4 else word


# words of every office: they say nothing about where a text belongs
_OFFICE = frozenset(
    _stem(w)
    for w in word_list(
        "decision, reason, record, records, result, results, outcome, side, sides, both, own, day, days, week, month, "
        "monthly, year, date, time, send, sent, received, compare, consolidate, list, data, information, status, "
        "detail, details, form, file, copy, number, working, create, complete, completed, completion, start, end, "
        "first, last, next, one, two, action, actions, person, people, team, management, reminder, note, notes"
    )
)


def _terms(text: str) -> frozenset[str]:
    words = re.findall(r"[a-z][a-z0-9&]+", re.sub(r"[/\-]", " ", text.lower()))
    return frozenset(_stem(w) for w in words if w not in _STOP and w not in _ACTIONS)


def _plain(text: str) -> str:
    """For “the same text”: without case, punctuation and spacing."""
    return " ".join(re.findall(r"[a-z0-9]+", text.lower()))


# ------------------------------------------------------------------------------------------------ the library as words
@dataclass
class _Process:
    pk: int
    code: str
    name: str
    parent: int
    steps: list[str]
    words: frozenset[str] = frozenset()
    step_words: list[frozenset[str]] = field(default_factory=list)
    plain: list[str] = field(default_factory=list)
    details: frozenset[str] = frozenset()  # purpose, scope, trigger and outcome

    @cached_property
    def said(self) -> frozenset[str]:
        return frozenset().union(*self.step_words)


# the process details that say what the process is about
DETAILS = (
    ("description", "Description / Purpose"),
    ("scope_exclusion", "Scope"),
    ("start_trigger", "Trigger"),
    ("outcome", "Outcome"),
)


class Corpus:
    """Every process in use, as words. Built once and kept until a process changes."""

    def __init__(self) -> None:
        areas = {a["pk"]: a for a in ProcessNode.objects.filter(level__lt=3).values("pk", "code", "name", "parent_id")}
        self.sub_names = {pk: a["name"] for pk, a in areas.items() if a["parent_id"]}
        self.area_words = {
            pk: _terms(f"{a['name']} {areas.get(a['parent_id'], {}).get('name', '')}") for pk, a in areas.items() if a["parent_id"]
        }
        self.processes: dict[int, _Process] = {}
        seen: Counter = Counter()
        self.sub_words: dict[int, Counter] = defaultdict(Counter)
        self.sub_size: Counter = Counter()
        self.slipped: dict[int, bool] = {}  # sub-functions whose lists stand in another order than their names
        rows = ProcessNode.objects.filter(level=3).exclude(status=ProcessNode.Status.RETIRED).order_by("code")
        for pk, code, name, parent, text, *details in rows.values_list(
            "pk", "code", "name", "parent_id", "to_be_activities", *(f for f, _ in DETAILS)
        ):
            steps = [s for g in outline(text) for s in g["steps"]]
            p = _Process(pk, code, name, parent, steps, _terms(name), [_terms(s) for s in steps], [_plain(s) for s in steps])
            p.details = _terms(" ".join(details))
            self.processes[pk] = p
            everything = p.words.union(*p.step_words)
            seen.update(everything)
            self.sub_words[parent].update(everything)
            self.sub_size[parent] += 1
        n = len(self.processes)
        self.weight = {w: math.log((n + 1) / (c + 0.5)) for w, c in seen.items()}
        self.names: dict[str, list[int]] = defaultdict(list)
        self.lists: dict[str, set[int]] = defaultdict(set)
        for p in self.processes.values():
            self.names[_plain(p.name)].append(p.pk)
            for s in set(p.plain):
                self.lists[s].add(p.pk)

    @cached_property
    def vocabulary(self) -> tuple[Counter, dict[str, list[str]]]:
        """In how many processes a word stands, and the well-known words by their first letter and length."""
        known: Counter = Counter()
        for p in self.processes.values():
            known.update(set(_words(" ".join([p.name, *p.steps]))))
        shelf: dict[str, list[str]] = defaultdict(list)
        for w, c in known.items():
            if c >= 6 and len(w) >= 5:
                shelf[f"{w[0]}{len(w)}"].append(w)
        return known, shelf

    def w(self, word: str) -> float:
        return self.weight.get(word, 7.0)

    def kinship(self, words: frozenset[str], p: _Process, skip: int | None = None) -> float:
        """0–1: how much of what the words say is found around the process (its name, sub-function, other steps, sister processes)."""
        total = sum(self.w(t) for t in words)
        if not total:
            return 1.0
        area = self.area_words.get(p.parent, frozenset())
        near = p.words | p.details | area if skip is not None else area
        rest = frozenset().union(*(s for i, s in enumerate(p.step_words) if i != skip)) if skip is not None else frozenset()
        own = p.words.union(*p.step_words)
        sisters = self.sub_words[p.parent]
        got = 0.0
        for t in words:
            others = sisters[t] - (t in own)
            got += self.w(t) * (1 if t in near else 0.8 if t in rest else min(0.8, 0.25 + 0.15 * others) if others > 0 else 0)
        return got / total

    def closest(self, words: frozenset[str], parent: int) -> tuple[float, int | None, int]:
        """The other sub-function that uses these words most: (share 0–1, sub-function, number of words it uses)."""
        total = sum(self.w(t) for t in words) or 1
        best: tuple[float, int | None, int] = (0.0, None, 0)
        for sub, size in self.sub_size.items():
            if sub == parent:
                continue
            used = [t for t in words if self.sub_words[sub][t]]
            share = sum(
                self.w(t) * (1 if t in self.area_words.get(sub, ()) else min(1, self.sub_words[sub][t] / max(2, 0.25 * size))) for t in used
            )
            if share / total > best[0]:
                best = (share / total, sub, len(used))
        return best

    @cached_property
    def by_sub(self) -> dict[int, list[_Process]]:
        out: dict[int, list[_Process]] = defaultdict(list)
        for p in self.processes.values():
            out[p.parent].append(p)
        return out

    def described(self, name: _Process, steps: _Process) -> float:
        """0–1: how much of the name of one process is said in the steps of a process."""
        total = sum(self.w(t) for t in name.words)
        return sum(self.w(t) for t in name.words if t in steps.said) / total if total else 1.0

    def misplaced(self, p: _Process) -> tuple[float, _Process | None]:
        """
        Does the list read like that of another process of the sub-function? (how much of its own name it says, the other process).
        Finds lists that slipped to another row of a sheet. One list that happens to use the words of its neighbour is no sign of
        that: it counts when many lists of the sub-function do, or when the two lists are swapped.
        """
        own, other = self._reads_like(p)
        if other is not None and not self._slipped(p.parent) and self._reads_like(other)[1] is not p:
            other = None
        return own, other

    def _slipped(self, sub: int) -> bool:
        if sub not in self.slipped:
            rows = self.by_sub[sub]
            n = sum(1 for p in rows if self._reads_like(p)[1] is not None)
            self.slipped[sub] = n >= 3 and n >= 0.3 * len(rows)
        return self.slipped[sub]

    def _reads_like(self, p: _Process) -> tuple[float, _Process | None]:
        own = self.described(p, p)
        if own >= 0.35 or not p.steps or not p.words:
            return own, None
        best, found = 0.0, None
        for other in self.by_sub[p.parent]:
            if other is p or not other.words:
                continue
            share = self.described(other, p)
            # a long name that is said in full says more than a short one
            value = share * min(1.0, sum(self.w(t) for t in other.words) / 10)
            if share >= 0.6 and share - own >= 0.4 and value > best:
                best, found = value, other
        return own, found

    def fit(self, text: str, p: _Process, also: frozenset[str] = frozenset(), *, detail: bool = False) -> tuple[str, int, object]:
        """
        Does a text about the process (a field of its details, an activity or a task of its model) belong to it?
        (status, percent, the process or the name of the sub-function it fits better). Compared with the name, the steps and the
        sub-function of the process and with ``also``. Words that stand in no process say nothing about where the text belongs.
        """
        words = frozenset(t for t in _terms(text) if t in self.weight)
        total = sum(self.w(t) for t in words)
        if not words:
            return GENERAL, 0, None
        near = p.words | p.said | also | (frozenset() if detail else p.details)
        area, sisters = self.area_words.get(p.parent, frozenset()), self.sub_words[p.parent]
        own = p.words | p.said
        got = 0.0
        for t in words:
            others = sisters[t] - (t in own)
            got += self.w(t) * (1 if t in near else 0.8 if t in area else min(0.6, 0.15 * others) if others > 0 else 0)
        share = got / total
        percent = round(100 * share)
        if share >= (0.3 if detail else 0.25):
            return RELATED, percent, None
        said = words - _OFFICE
        if len(said) < 3 or sum(self.w(t) for t in said) < 9:  # too little to say where it belongs
            return GENERAL, percent, None
        best, other = 0.0, None
        for q in self.processes.values():
            if q is not p and (words & q.said or words & q.words):
                theirs = sum(self.w(t) for t in words if t in q.words or t in q.said) / total
                if theirs > best:
                    best, other = theirs, q
        if other and best - share >= 0.4 and (best >= 0.6 or (share < 0.1 and len(said) >= 4)):
            return CHECK, percent, other
        far, sub, used = self.closest(words, p.parent)
        if far >= 0.5 and used >= 2:
            return CHECK, percent, self.sub_names.get(sub, "") if sub else None
        # a long text about the process that shares almost nothing with it
        return (CHECK if detail and len(words) >= 8 else GENERAL), percent, None

    def judge(self, p: _Process, i: int) -> tuple[str, int, int | None]:
        """(related | general | check, percent, the sub-function that fits better)."""
        words = p.step_words[i]
        own = self.kinship(words, p, i)
        percent = round(100 * own)
        if own >= 0.2:
            return RELATED, percent, None
        share, sub, used = self.closest(words, p.parent)
        return (CHECK, percent, sub) if share >= 0.5 and used >= 2 else (GENERAL, percent, None)


_kept: dict[str, tuple] = {}


def corpus() -> Corpus:
    """Kept in the memory of the server process, next to the state of the library it was made from."""
    from apps.core import answers

    state = answers.state([ProcessNode])
    if _kept.get("state") != state:
        _kept["corpus"], _kept["state"] = Corpus(), state
    return _kept["corpus"]


# ------------------------------------------------------------------------------------------------ typing errors
def _words(text: str) -> list[str]:
    return re.findall(r"\b[a-z]{5,}\b", re.sub(r"\b\w*[A-Z]\w*[A-Z]\w*\b", " ", text).lower())


_SPELLINGS = [
    ("isation", "ization"),
    ("ise", "ize"),
    ("ising", "izing"),
    ("yse", "yze"),
    ("our", "or"),
    ("ll", "l"),
    ("tre", "ter"),
    ("ce", "se"),
]


def _same_word(a: str, b: str) -> bool:
    """Forms of one word (plural, tense) and British / American spelling."""
    if _stem(a) == _stem(b) or a.startswith(b) or b.startswith(a):
        return True
    return any(a.replace(x, y) == b.replace(x, y) for x, y in _SPELLINGS)


def _one_apart(a: str, b: str) -> bool:
    """One letter more, less, different, or two neighbours swapped."""
    if abs(len(a) - len(b)) > 1:
        return False
    i = 0
    while i < min(len(a), len(b)) and a[i] == b[i]:
        i += 1
    if len(a) == len(b):
        return a[i + 1 :] == b[i + 1 :] or (a[i : i + 2] == b[i : i + 2][::-1] and a[i + 2 :] == b[i + 2 :])
    longer, shorter = (a, b) if len(a) > len(b) else (b, a)
    return longer[i + 1 :] == shorter[i:]


# words that are right although they are rare here and close to a common one
_FINE = set(
    word_list(
        "clause, clauses, cleansing, computing, competing, completing, competed, completed, conformed, confirmed, lightning, lighting, "
        "stocking, stacking, contacts, contracts, contact, contract, casting, costing, posting, testing, statute, personal, personnel, "
        "graduation, categorise, categorize, categories, adaption, adoption, relating, planting, planning, plating, printing, pointing, principal, principle, marketing, affect, effect"
    )
)


def _likely(wrong: str, right: str) -> bool:
    """A letter that is missing, doubled or swapped is a typing error; another letter only between vowels or b, p and v."""
    if len(wrong) != len(right):
        return True
    differ = [(a, b) for a, b in zip(wrong, right, strict=True) if a != b]
    return len(differ) == 2 or all({a, b} <= set("aeiou") or {a, b} <= set("bpv") for a, b in differ)


def typing_errors(text: str, c: Corpus) -> list[tuple[str, str]]:
    """Words that stand in hardly any process and are one letter away from a word that many processes use."""
    known, shelf = c.vocabulary
    out = []
    for w in dict.fromkeys(_words(text)):
        if len(w) < 7 or known[w] > 2 or w in _FINE:
            continue
        near = [k for d in (-1, 0, 1) for k in shelf.get(f"{w[0]}{len(w) + d}", ()) if _one_apart(w, k) and _likely(w, k)]
        if near and not any(_same_word(w, k) for k in near):
            out.append((w, max(near, key=lambda k: known[k])))
    return out


# ------------------------------------------------------------------------------------------------ one process
class _Report:
    def __init__(self, process: ProcessNode) -> None:
        self.process = process
        self.results: dict[str, float] = {}  # check → share that is in order, 0–1; checks that do not apply are left out
        self.findings: list[dict] = []

    def add(self, check: str, share: float | bool) -> None:
        self.results[check] = float(share)

    def say(self, check: str, text: str, step: int | None = None, words: str = "") -> None:
        area, severity, label = CHECKS[check]
        self.findings.append(
            {
                "code": self.process.code,
                "process": self.process.name,
                "check": check,
                "area": area,
                "severity": severity,
                "label": label,
                "step": step,
                "text": words,
                "detail": text,
            }
        )

    @property
    def areas(self) -> dict[str, tuple[float, int]]:
        """area → (weight in order, weight checked)"""
        out: dict[str, tuple[float, int]] = {}
        for c, v in self.results.items():
            area, severity, _ = CHECKS[c]
            got, all_ = out.get(area, (0.0, 0))
            out[area] = (got + WEIGHT[severity] * v, all_ + WEIGHT[severity])
        return out

    @property
    def score(self) -> int:
        total = sum(WEIGHT[CHECKS[c][1]] for c in self.results)
        score = round(100 * sum(WEIGHT[CHECKS[c][1]] * v for c, v in self.results.items()) / total) if total else 0
        # without a list of its own the rest of the data says little: such a process always needs attention
        return min(score, NO_LIST_MAX) if min(self.results.get("list", 1), self.results.get("matched", 1)) < 1 else score


NO_LIST_MAX = 50


def grade(score: float) -> str:
    return "Good" if score >= 90 else "Fair" if score >= 70 else "Needs attention"


def _acts(step: str, verbs: set[str]) -> bool:
    """Does the step say what is done? “Check …”, “Checking …”, “Bedding: place …”, “BU to provide …”, “Independently verify …”."""
    starts = [step, *([step.split(":", 1)[1]] if ":" in step[:60] else [])]
    if m := re.match(r"^(?:[\w/&-]+\s+){1,4}to\s+(\w+)", step):
        starts.append(m[1])
    if re.match(r"(?:upon|if|when|once|for|in case|after|before|at|during|where)\b", step, re.I):
        return True
    for text in starts:
        words = [w for w in re.findall(r"[a-z]+(?:-[a-z]+)?", text.lower())[:2] if w]
        if len(words) == 2 and words[0].endswith("ly"):
            words = words[1:]
        word = words[0].removeprefix("re-") if words else ""
        stem = word.removesuffix("ing")
        if {word, stem, stem + "e", re.sub(r"(.)\1$", r"\1", stem), word.removeprefix("re")} & verbs:
            return True
    return False


def _numbers(text: str) -> tuple[list[int], bool]:
    """The numbers people wrote at the start of the lines, and whether several steps share a line."""
    lines = [x.strip() for x in str(text or "").replace("\r", "").split("\n") if x.strip()]
    found = [int(m[1]) for x in lines if (m := re.match(r"^(\d{1,3})\s*[.)\-]\s*(?=\D)", x))]
    steps = sum(len(g["steps"]) for g in outline(text))
    return found, bool(found) and steps > len(lines)


def _check(process: ProcessNode, c: Corpus, ctx: dict) -> tuple[_Report, list[dict], dict]:
    r = _Report(process)
    groups = outline(process.to_be_activities)
    steps = [s for g in groups for s in g["steps"]]
    me = c.processes.get(process.pk)
    top = ctx["max"]

    # ---- completeness
    r.add("list", bool(steps))
    if not steps:
        r.say("list", "The field TO-BE activities is empty.")
    else:
        ok = FEW_STEPS <= len(steps) <= max(top * 3, 40) and (any(g["title"] for g in groups) or len(steps) <= max(top, 20))
        r.add("list_size", ok)
        if len(steps) < FEW_STEPS:
            r.say("list_size", f"Only {len(steps)} {'step' if len(steps) == 1 else 'steps'}. The process is hardly described.")
        elif not ok:
            r.say("list_size", f"{len(steps)} steps without headings. Group them, or split the process.")
    missing = standard.missing_required(process)
    if not steps and "TO-BE Activities" in missing:
        missing.remove("TO-BE Activities")
    r.add("profile", 1 - min(1, len(missing) / ctx["required"]))
    if missing:
        r.say("profile", f"{len(missing)} required {'field is' if len(missing) == 1 else 'fields are'} empty: {', '.join(missing)}.")
    r.add("location", bool(process.delivery_location))
    if not process.delivery_location:
        r.say("location", "The field Offshore / Onshore is empty.")
    lacking = [n for n, v in (("entities", process.entities), ("domains", process.domains)) if not v]
    r.add("applicability", not lacking)
    if lacking:
        r.say("applicability", f"No applicable {' and '.join(lacking)}.")

    # ---- the words of the steps
    rows: list[dict] = []
    if steps and me:
        bad = {"wording": 0, "one_step": 0}
        for i, s in enumerate(steps):
            if not _acts(s, ctx["verbs"]):
                bad["wording"] += 1
                r.say("wording", f"Starts with “{s.split()[0]}”. Say what is done, for example “Check the request”.", i + 1, s)
            if len(s.split()) > MANY_WORDS:
                bad["one_step"] += 1
                r.say("one_step", f"{len(s.split())} words. Split it into several steps.", i + 1, s)
        for key, n in bad.items():
            r.add(key, 1 - n / len(steps))
        numbers, shared = _numbers(process.to_be_activities)
        jumps = [b for a, b in zip(numbers, numbers[1:], strict=False) if b not in (a + 1, 1)]
        r.add("numbering", not jumps and not shared)
        if shared:
            r.say("numbering", "Several steps stand on one line. They are read by their numbers.")
        elif jumps:
            r.say("numbering", f"The numbers do not follow on: step {jumps[0]} comes after another number than {jumps[0] - 1}.")
        errors = [(i, e) for i, s in enumerate([process.name, *steps]) for e in typing_errors(s, c)]
        r.add("spelling", 1 - min(1, len(errors) / 3))
        for i, (wrong, right) in errors:
            r.say("spelling", f"“{wrong}”: is “{right}” meant?", i or None, steps[i - 1] if i else process.name)

        # ---- relevance
        own_name, other = c.misplaced(me)
        r.add("matched", other is None)
        if other:
            r.say(
                "matched",
                f"The list says {round(100 * own_name)}% of the name of this process and reads more like {ctx['name'](other)}. "
                "The list may stand with the wrong process.",
            )
        off = 0
        for i, s in enumerate(steps):
            status, percent, sub = c.judge(me, i)
            better = c.sub_names.get(sub, "") if sub else ""
            if other:  # the list as a whole belongs elsewhere
                status, better = CHECK, ctx["name"](other)
            rows.append(
                {
                    "code": process.code,
                    "process": process.name,
                    "no": i + 1,
                    "text": s,
                    "status": status,
                    "match": percent,
                    "closer": better,
                }
            )
            if status == CHECK and not other:
                off += 1
                r.say(
                    "related",
                    f"Shares {percent}% of its words with the process and its sub-function. The words fit {better} better.",
                    i + 1,
                    s,
                )
        r.add("related", 1 - off / len(steps))
        everything = me.words.union(*me.step_words)
        own = c.kinship(everything, me)
        share, sub, used = c.closest(everything, me.parent)
        alone = c.sub_size[me.parent] < 2
        fits = alone or own >= 0.12 or share < 0.45 or used < 3
        r.add("placed", fits)
        if not fits:
            r.say(
                "placed",
                f"Name and activities have more in common with {c.sub_names.get(sub, '')} than with {c.sub_names.get(me.parent, '')}.",
            )

        # ---- uniqueness
        first_at: dict[str, int] = {}
        twice = 0
        for i, s in enumerate(me.plain):
            if s and s in first_at:
                twice += 1
                r.say("repeated", f"The same as step {first_at[s]}.", i + 1, steps[i])
            first_at.setdefault(s, i + 1)
        r.add("repeated", not twice)
        if len(set(me.plain)) >= FEW_STEPS:
            common: Counter = Counter(pk for s in set(me.plain) for pk in c.lists[s] if pk != me.pk)
            same = [(n, c.processes[pk]) for pk, n in common.most_common(5) if n >= 0.6 * len(set(me.plain)) and n >= 3]
            r.add("same_list", not same)
            for n, other in same[:3]:
                r.say("same_list", f"{n} of {len(steps)} steps are also the steps of {ctx['name'](other)}.")
    if me:
        namesakes = [c.processes[pk] for pk in c.names[_plain(process.name)] if pk != me.pk]
        r.add("same_name", not namesakes)
        for other in namesakes[:3]:
            r.say("same_name", f"Same name as {ctx['name'](other)}.")

    # ---- consistency
    sub, fn = process.parent, process.parent.parent if process.parent else None
    wrong = []
    if not re.fullmatch(ctx["pattern"], process.code):
        wrong.append(f"it does not follow the rule ({ctx['hint']})")
    parts = process.code.split("-")
    if sub and fn and len(parts) == 4:
        if parts[0] != shown_code(sub.code):
            wrong.append(f"it starts with {parts[0]}, the sub-function is {shown_code(sub.code)}")
        if parts[1] != shown_code(fn.code):
            wrong.append(f"it names the function {parts[1]}, the function is {shown_code(fn.code)}")
        if fn.number and parts[2].isdigit() and int(parts[2]) != fn.number:
            wrong.append(f"it has the function number {parts[2]}, the function is number {fn.number}")
    r.add("code", not wrong)
    if wrong:
        r.say("code", f"{process.code}: {'; '.join(wrong)}.")
    differs = [
        f"{label} is “{getattr(process, f) or 'empty'}”, its sub-function has “{getattr(sub, f)}”"
        for f, label in (("job_family", "Job family"), ("sub_job_family", "Sub-job family"))
        if sub and getattr(sub, f) and getattr(process, f) != getattr(sub, f)
    ]
    r.add("job_family", not differs)
    if differs:
        r.say("job_family", f"{'; '.join(differs)}.")
    unknown = [f"entity {x}" for x in process.entities or [] if x not in ctx["entities"]]
    unknown += [f"domain {x}" for x in process.domains or [] if x not in ctx["domains"]]
    r.add("references", not unknown)
    if unknown:
        r.say("references", f"Not in the reference data: {', '.join(unknown)}.")

    # ---- integrity
    linked = [(w, n) for w, rel in (("Previous", process.previous_processes), ("Next", process.next_processes)) for n in rel.all()]
    if linked:
        broken = [(w, n) for w, n in linked if n.status == ProcessNode.Status.RETIRED or n.pk == process.pk]
        r.add("links", not broken)
        for w, n in broken:
            r.say("links", f"{w} process {n.shown} is {'this process itself' if n.pk == process.pk else 'retired'}.")
    model = ctx["models"].get(process.pk)
    if model and steps:
        texts = [_plain(" ".join([a["name"], a["description"], *a["tasks"]])) for a in model]
        everything = " ".join(texts)
        words = [_terms(m) for m in texts]
        gone = 0
        for i, s in enumerate(steps):
            mine = _terms(s)
            if _plain(s) in everything or (mine and max((len(mine & x) / len(mine) for x in words), default=0) >= 0.6):
                continue
            gone += 1
            r.say("model", "This step is not in the working model. Generate the model again, or add the activity.", i + 1, s)
        r.add("model", 1 - gone / len(steps))
    context = (
        _context(process, me, model or [], rows, r, c, ctx) if me else {"match": None, "parts": [], "details": [], "model": [], "tasks": []}
    )
    r.findings.sort(key=lambda f: (-WEIGHT[f["severity"]], AREAS.index(f["area"]), f["step"] or 0))
    return r, rows, context


def _context(process: ProcessNode, me: _Process, model: list[dict], steps: list[dict], r: _Report, c: Corpus, ctx: dict) -> dict:
    """Do the process details, the TO-BE activities and the activities and tasks of the model speak of the same work?"""

    def look(text: str, also: frozenset[str] = frozenset(), detail: bool = False) -> dict:
        status, percent, better = c.fit(text, me, also, detail=detail)
        return {
            "text": text,
            "status": status,
            "match": percent,
            "closer": ctx["name"](better) if isinstance(better, _Process) else better or "",
        }

    def why(row: dict, what: str) -> str:
        better = f" The words fit {row['closer']} better." if row["closer"] else " Compare it with the TO-BE activities."
        return f"Shares {row['match']}% of its words with {what}.{better}"

    details, activities, tasks = [], [], []
    if steps:
        texts = [(label, getattr(process, f)) for f, label in DETAILS]
        texts.append(("KPIs", ", ".join(m.name for m in process.measures.all())))
        for label, text in texts:
            if text.strip():
                row = {"field": label} | look(text.strip(), detail=True)
                details.append(row)
                if row["status"] == CHECK:
                    r.say("details", f"{label}: {why(row, 'the name and the TO-BE activities of the process')}", words=text.strip())
    for at, a in enumerate(model):
        row = {"activity": a["name"]} | look(": ".join(x for x in (a["name"], a["description"]) if x))
        activities.append(row)
        if row["status"] == CHECK:
            r.say("model_fit", f"Activity of the model. {why(row, 'the process')}", words=a["name"])
        mine = _terms(f"{a['name']} {a['description']}")
        for i, t in enumerate(a["tasks"], start=1):
            row = {"activity": a["name"], "at": at, "no": i} | look(t, mine)
            tasks.append(row)
            if row["status"] == CHECK:
                r.say("tasks_fit", f"Task {i} of the activity “{a['name']}”. {why(row, 'its activity and the process')}", words=t)
    parts = []
    for name, check, rows in (
        ("TO-BE activities", None, steps),
        ("Process details", "details", details),
        ("Model activities", "model_fit", activities),
        ("Tasks", "tasks_fit", tasks),
    ):
        n = Counter(x["status"] for x in rows)
        says = n[RELATED] + n[CHECK]
        if check and rows:
            r.add(check, 1 - n[CHECK] / len(rows))
        parts.append(
            {
                "name": name,
                "compared": len(rows),
                "related": n[RELATED],
                "general": n[GENERAL],
                "check": n[CHECK],
                "match": round(100 * n[RELATED] / says) if says else None,
            }
        )
    shares = [x["match"] for x in parts if x["match"] is not None]
    match = round(sum(shares) / len(shares)) if shares else None
    return {"match": match, "parts": parts, "details": details, "model": activities, "tasks": tasks}


def _models(ids: list[int]) -> dict[int, list[dict]]:
    """process → the activities of its working model in order: name, description, tasks."""
    out: dict[int, list[dict]] = {}
    at: dict[int, dict] = {}
    acts = Activity.objects.filter(process_id__in=ids, in_current_model=True).order_by("process_id", "order", "pk")
    for pk, process, name, description in acts.values_list("pk", "process_id", "name", "description"):
        at[pk] = {"name": name, "description": description, "tasks": []}
        out.setdefault(process, []).append(at[pk])
    for act, description in Task.objects.filter(activity_id__in=at).order_by("order").values_list("activity_id", "description"):
        at[act]["tasks"].append(description)
    return out


# ------------------------------------------------------------------------------------------------ a part of the library
def run(node: ProcessNode | None, user) -> dict:
    """The check of a process, or of every process in use (below a function or sub-function) that the user can see."""
    qs = ProcessNode.objects.filter(level=3)
    if node and node.level == 3:
        qs = qs.filter(pk=node.pk)
    else:
        qs = qs.exclude(status=ProcessNode.Status.RETIRED)
        if node:
            qs = qs.filter(**{"parent" if node.level == 2 else "parent__parent": node})
    visible = access.visible_node_ids(user)
    if visible is not None:
        qs = qs.filter(pk__in=visible)
    processes = list(
        qs.select_related("parent__parent")
        .prefetch_related("measures", "versions", "previous_processes", "next_processes")
        .order_by("parent__order", "parent__code", "order", "code")
    )
    c = corpus()
    pattern, hint = code_rule(3)

    def name(p: _Process) -> str:
        return f"{p.code} {p.name}" if visible is None or p.pk in visible else "a process outside your access"

    ctx = {
        "max": get_settings()["standard"]["activities_max"],
        "required": sum(1 for a in standard.PROFILE if a.required and not a.derived),
        "verbs": _verbs() | {v.lower() for v in word_list(_EXTRA_VERBS)},
        "entities": set(BusinessUnit.objects.values_list("code", flat=True)),
        "domains": set(ReferenceItem.objects.filter(category="domain").values_list("code", flat=True)),
        "pattern": pattern,
        "hint": hint,
        "models": _models([p.pk for p in processes]),
        "name": name,
    }
    rows, findings, steps, reports = [], [], [], []
    context: dict = {}
    tally: dict[str, list[float]] = {k: [] for k in CHECKS}
    for p in processes:
        r, activities, context = _check(p, c, ctx)
        reports.append((p, r))
        for k, v in r.results.items():
            tally[k].append(v)
        n = Counter(f["severity"] for f in r.findings)
        rows.append(
            {
                "code": p.code,
                "name": p.name,
                "sub_function": {"code": p.parent.code, "name": p.parent.name},
                "score": r.score,
                "grade": grade(r.score),
                "steps": len(activities),
                "to_check": sum(1 for a in activities if a["status"] == CHECK),
                "match": context["match"],
                "high": n[HIGH],
                "medium": n[MEDIUM],
                "low": n[LOW],
                "modelled": p.pk in ctx["models"],
            }
        )
        findings += r.findings
        steps += activities
    whole = _group(reports)
    matches = [r["match"] for r in rows if r["match"] is not None]
    kinds = Counter(s["status"] for s in steps)
    by_severity = Counter(f["severity"] for f in findings)
    return {
        "node": {"code": node.code, "shown": node.shown, "name": node.name, "level": node.level} if node else None,
        "checked_at": timezone.now(),
        **whole,
        "match": round(sum(matches) / len(matches), 1) if matches else None,
        "groups": _groups(reports, node),
        "totals": {
            "processes": len(rows),
            "without_list": sum(1 for r in rows if not r["steps"]),
            "steps": len(steps),
            "related": kinds[RELATED],
            "general": kinds[GENERAL],
            "check": kinds[CHECK],
            "high": by_severity[HIGH],
            "medium": by_severity[MEDIUM],
            "low": by_severity[LOW],
            "good": sum(1 for r in rows if r["grade"] == "Good"),
            "fair": sum(1 for r in rows if r["grade"] == "Fair"),
            "attention": sum(1 for r in rows if r["grade"] == "Needs attention"),
        },
        "alerts": _alerts(processes, findings, c),
        "checks": [
            {
                "id": k,
                "area": area,
                "severity": severity,
                "label": label,
                "checked": len(tally[k]),
                "passed": sum(1 for v in tally[k] if v >= 1),
            }
            for k, (area, severity, label) in CHECKS.items()
        ],
        "processes": rows,
        "findings": findings,
        "activities": steps,
        "context": context if node and node.level == 3 else None,
    }


def _group(reports: list[tuple[ProcessNode, _Report]]) -> dict:
    """The percentage of a part of the library: the average score of its processes, and how far each area is in order."""
    scores = [r.score for _p, r in reports]
    percent = round(sum(scores) / len(scores), 1) if scores else 0.0
    areas: dict[str, tuple[float, int]] = {}
    for _p, r in reports:
        for area, (got, all_) in r.areas.items():
            a, b = areas.get(area, (0.0, 0))
            areas[area] = (a + got, b + all_)
    grades = Counter(grade(s) for s in scores)
    return {
        "percent": percent,
        "grade": grade(percent) if scores else "",
        "areas": [{"area": a, "percent": round(100 * areas[a][0] / areas[a][1], 1)} for a in AREAS if a in areas],
        "size": {
            "processes": len(scores),
            "good": grades["Good"],
            "fair": grades["Fair"],
            "attention": grades["Needs attention"],
            "high": sum(1 for _p, r in reports for f in r.findings if f["severity"] == HIGH),
        },
    }


def _groups(reports: list[tuple[ProcessNode, _Report]], node: ProcessNode | None) -> list[dict]:
    """The same percentage for every sub-function (of a function), or for every function with its sub-functions."""
    if node and node.level > 1:
        return []
    below: dict[int, list] = defaultdict(list)
    at: dict[int, ProcessNode] = {}
    for p, r in reports:
        part = p.parent if node else p.parent.parent
        at[part.pk] = part
        below[part.pk].append((p, r))
    out = []
    for pk, some in below.items():
        part = at[pk]
        row = {"code": part.code, "shown": part.shown, "name": part.name, **_group(some)}
        out.append(row if node else row | {"groups": _groups(some, part)})
    return sorted(out, key=lambda g: (-g["percent"], g["code"]))


def overview(user) -> dict:
    """The percentage of every function and sub-function that the user can see."""
    out = run(None, user)
    return {k: out[k] for k in ("checked_at", "percent", "grade", "areas", "size", "match", "groups")}


def _alerts(processes: list[ProcessNode], findings: list[dict], c: Corpus) -> list[str]:
    """What only shows when many processes are looked at together."""
    out = []
    size = Counter(p.parent_id for p in processes)
    sub_of = {p.code: p.parent_id for p in processes}
    wrong = Counter(sub_of[f["code"]] for f in findings if f["check"] == "matched")
    for sub, n in wrong.most_common():
        if n >= 3 and n >= 0.3 * size[sub]:
            out.append(
                f"{c.sub_names.get(sub, '')}: {n} of {size[sub]} activity lists read like the list of another process of the sub-function. "
                "Names and lists were probably sorted differently in the source file. Compare the rows with the source before using them."
            )
    return out


_EXTRA_VERBS = (
    "Abide, Accompany, Achieve, Acquire, Act, Activate, Adapt, Add, Adhere, Adjust, Administer, Adopt, Aggregate, Alert, Amend, Announce, "
    "Answer, Appoint, Appraise, Arbitrate, Arrest, Ascertain, Ask, Assemble, Assist, Assure, Audit, Authorise, Authorize, Avoid, Award, Back, "
    "Balance, Baseline, Batch, Begin, Benchmark, Bill, Blast, Block, Book, Brief, Bring, Build, Buy, Calibrate, Call, Carry, Cascade, Cast, "
    "Categorise, Categorize, Certify, Challenge, Change, Charge, Chase, Choose, Circulate, Claim, Clarify, Classify, Clean, Clear, Collaborate, "
    "Combine, Commission, Commit, Compute, Conclude, Configure, Connect, Consider, Construct, Consult, Contact, Continue, Contribute, Convene, "
    "Convert, Correct, Correlate, Cover, Cross-check, Cure, Cut, Deactivate, Deal, Decide, Decommission, Deduct, Defend, Demobilise, Demobilize, "
    "Demonstrate, Derive, Describe, Design, Detail, Detect, Diagnose, Digitise, Direct, Disburse, Discontinue, Dispatch, Display, Dispose, "
    "Disseminate, Divide, Download, Draft, Draw, Drill, Drive, Earn, Edit, Educate, Elaborate, Elicit, Embed, Employ, Enable, Enforce, Engage, "
    "Enhance, Enrol, Enroll, Erect, Examine, Exchange, Expedite, Explain, Explore, Export, Expose, Extend, Fabricate, Facilitate, Feed, Fill, "
    "Filter, Finalise, Finance, Fix, Flag, Forecast, Form, Formulate, Freeze, Fund, Gather, Get, Give, Govern, Grade, Grant, Grout, Group, Grow, "
    "Guide, Hand, Handover, Harmonise, Harmonize, Help, Highlight, Hold, Host, House, Import, Improve, Incorporate, Increase, Induct, Influence, "
    "Initialise, Input, Insert, Integrate, Interface, Interpret, Interview, Introduce, Invite, Invoice, Isolate, Join, Judge, Justify, Keep, "
    "Kick, Know, Lay, Learn, Lease, Let, Level, Leverage, Liaise, Lift, Limit, Line, Link, Localise, Localize, Locate, Lock, Look, Lower, Make, "
    "Map, Market, Master, Mitigate, Mix, Mobilize, Model, Modify, Name, Nominate, Normalise, Normalize, Note, Number, Offer, Onboard, Open, "
    "Optimise, Optimize, Orient, Oversee, Pack, Park, Participate, Pass, Patch, Perform, Pilot, Place, Pour, Predict, Prequalify, Prescribe, "
    "Preserve, Prevent, Price, Prioritise, Prioritize, Profile, Program, Progress, Promote, Propose, Protect, Prove, Pull, Pursue, Push, Put, "
    "Qualify, Quantify, Quarantine, Quote, Rank, Rate, React, Read, Realise, Realize, Reassess, Rebaseline, Recalculate, Recognise, Recognize, "
    "Recommend, Recover, Recruit, Redirect, Reduce, Refer, Refine, Reflect, Refresh, Refuse, Regularise, Reinforce, Reinstate, Reissue, Relocate, "
    "Remediate, Remind, Render, Rent, Reopen, Reorder, Repeat, Reply, Represent, Rescue, Research, Reserve, Respond, Restrict, Restrike, Resubmit, "
    "Retain, Retire, Reuse, Revalidate, Revise, Revoke, Roll, Rotate, Sample, Satisfy, Screen, Screed, Seal, Search, Secure, See, Seek, Segment, "
    "Segregate, Separate, Sequence, Serve, Service, Setup, Shape, Ship, Shortlist, Show, Shut, Simplify, Simulate, Size, Solicit, Solve, Source, "
    "Specify, Spray, Stage, Stamp, Standardise, Standardize, State, Stock, Store, Streamline, Strengthen, Strike, Structure, Study, Substantiate, "
    "Summarise, Supply, Surface, Survey, Sustain, Switch, Synchronise, Synchronize, Synthesize, Tag, Tailor, Take, Target, Tender, Terminate, "
    "Tie, Top, Trace, Trade, Translate, Treat, Trial, Troubleshoot, Try, Tune, Turn, Undertake, Unify, Unload, Upgrade, Utilise, Utilize, Value, "
    "Eliminate, Redeploy, Reallocate, Rebalance, Redistribute, Dismantle, Dispense, Excavate, Backfill, Trim, Compact, Spread, Heat, Finish, "
    "Phase, Automate, Pool, Rig, Fit, Recall, Barricade, Instruct, Chair, Comply, Own, Score, Split, Originate, Sell, Tighten, Table, Extract, "
    "Instantiate, Resequence, Demould, Stress, Energize, Joint, Flush, Gland, Rip, Point, Blend, Prune, Plant, Attempt, Declare, Crush, "
    "Disassemble, Swap, Scale, Coach, Supersede, Collate, Programme, Disconnect, Suspend, Age, Photograph, Exclude, Remeasure, Federate, "
    "Populate, Action, Trend, Go, Reclassify, Cleanse, Watch, Fulfil, Stay, Empty, Reach, Discover, Recycle, Differentiate, Incubate, Budget, "
    "Fine-tune, Time-phase, Fine-grade, Pressure-test, Quality-check, Self-check, Retest, Break, Include, Use, Require, Plan, Analyze, "
    "View, Visit, Walk, Warn, Wash, Water, Withdraw, Withhold, Witness, Work"
)
