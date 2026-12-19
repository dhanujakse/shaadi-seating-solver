"""Changes somebody asks for in one sentence, such as "Add guest Priya from the Iyer family".

We only prepare them. Nothing is saved until the organizer chooses "Yes, do it". When a sentence is not completely
clear we prepare nothing, and the chatbot shows the steps instead.
"""
from __future__ import annotations

import re
from datetime import date
from typing import Any, Callable, Dict, Optional, Tuple

from .. import same
from ..models import AssistantPendingAction, User
from . import answers, tools
from .answers import Question, Reply, Wed

Prepared = Optional[Tuple[Reply, Optional[AssistantPendingAction]]]
Run = Callable[[str, Dict[str, Any]], Optional[AssistantPendingAction]]

_NAMES = "jan january|feb february|mar march|apr april|may|jun june|jul july|aug august|sep sept september|oct october|nov november|dec december"
_MONTHS = {m: i for i, names in enumerate(_NAMES.split("|"), 1) for m in names.split()}
_MONTH = "|".join(sorted(_MONTHS, key=len, reverse=True))
_DATES = [re.compile(p, re.I) for p in (
    r"\b(?P<y>20\d\d)[-/.](?P<m>\d{1,2})[-/.](?P<d>\d{1,2})\b",
    r"\b(?P<d>\d{1,2})[-/.](?P<m>\d{1,2})[-/.](?P<y>20\d\d)\b",  # as it is written in India: the day first
    rf"\b(?P<d>\d{{1,2}})(?:st|nd|rd|th)?(?: of)?\s+(?P<m>{_MONTH})\b(?:,?\s+(?P<y>20\d\d)\b)?",
    rf"\b(?P<m>{_MONTH})\s+(?P<d>\d{{1,2}})(?:st|nd|rd|th)?\b(?:,?\s+(?P<y>20\d\d)\b)?",
)]
_CLOCK = r"(\d{1,2})(?:[:.](\d\d))?\s*([ap])\.?m\b\.?"
_TIME = re.compile(rf"\b(?:at|from)\s+{_CLOCK}(?:\s*(?:to|till|until|-|–)\s*{_CLOCK})?", re.I)
_POLITE = re.compile(r"^\s*(?:(?:please|kindly|can you|could you|will you|i want to|i need to|i would like to)\s+)+", re.I)
_NOT = re.compile(r"\b(?:not|don'?t|don’t|never|without)\b", re.I)
_ADD = r"(?:add|create|make|register|plan|start)\s+(?:(?:an?|the|my|our|one|new)\s+)*"
_EDGES = " .,!?:;\"'“”"


def _clean(text: str) -> str:
    return " ".join(text.strip(_EDGES).split())


def _day(text: str, near: Optional[date] = None) -> Tuple[Optional[date], str]:
    """The date in a sentence, and the sentence without it. A date without a year is the one closest to the wedding, or the next one."""
    today = date.today()
    for pattern in _DATES:
        for m in pattern.finditer(text):
            month = _MONTHS.get(m["m"].lower()) or int(m["m"])
            days = []
            for year in [int(m["y"])] if m["y"] else [(near or today).year + i for i in (-1, 0, 1)]:
                try:
                    days.append(date(year, month, int(m["d"])))
                except ValueError:
                    pass
            if not m["y"] and not near:
                days = [d for d in days if d >= today]
            if days:
                before = re.sub(r"(?:[\s,]+(?:on|from|starting|starts|dated|the))*[\s,]*$", "", " " + text[:m.start()], flags=re.I)
                return min(days, key=lambda d: abs((d - (near or today)).days)), f"{before} {text[m.end():]}".strip()
    return None, text


def _times(text: str) -> Tuple[Optional[Tuple[str, str]], str]:
    m = _TIME.search(text)
    if not m:
        return None, text
    clock = lambda hour, minute, half: (int(hour) % 12 + (12 if half.lower() == "p" else 0)) * 60 + int(minute or 0)  # noqa: E731
    start = clock(m[1], m[2], m[3])
    end = clock(m[4], m[5], m[6]) if m[4] else min(start + 4 * 60, 23 * 60 + 59)
    if int(m[1]) > 12 or end <= start:
        return None, text
    show = lambda t: f"{t // 60:02}:{t % 60:02}"  # noqa: E731
    return (show(start), show(end)), text[:m.start()] + text[m.end():]


def _name(text: str) -> str:
    """A name, or nothing when there are words in it that do not belong in one."""
    text = _clean(text)
    words = set(same.plain(text).split())
    return text if 2 <= len(text) <= 80 and words and not re.search(r"[\d,;:!?@/]", text) and not words & answers.EVERY_WORD else ""


def _ready(key: str, text: str, action: Optional[AssistantPendingAction], hint: str = "") -> Prepared:
    return (Reply(key, f"{text} Choose “Yes, do it” if this is right. Nothing is saved until then.{hint}"), action) if action else None


# ── In a wedding ──────────────────────────────────────────────────────────────
def in_wedding(message: str, w: Wed, q: Question, own: Optional[Reply], context: Dict[str, Any]) -> Prepared:
    if w.is_couple or _NOT.search(message):
        return None

    def run(name: str, args: Dict[str, Any]) -> Optional[AssistantPendingAction]:
        return tools.execute_tool(name, args, w.wedding, w.user, context)[1]

    text = _POLITE.sub("", message.strip())
    prepared = _guest(text, run) or _event(text, w, run)
    if prepared is None and own and own.order and not q.left:
        prepared = _remove(q, own.key, run) or _plan(q, w, own.key, run)
    return prepared


def _guest(text: str, run: Run) -> Prepared:
    rest = re.match(rf"{_ADD}(?:guest|person)\b(?:\s+(?:named|called))?\s*:?\s+(?P<name>.+)$", text, re.I) or re.match(
        r"add\s+(?P<name>.+?)(?:\s+as\s+(?:a\s+)?guest|\s+(?:to|in|on)\s+(?:(?:the|my|our)\s+)?(?:guest\s*)?list)\W*$", text, re.I)
    said = rest["name"] if rest else text[4:] if re.match(r"add\s", text, re.I) else ""
    with_family = re.match(r"(?P<name>.+?)\s+(?:from|of|in|to|with)\s+(?:the\s+)?(?P<family>.+?)\s+family\W*$", said, re.I)
    if not rest and not with_family:
        return None
    name = _name(with_family["name"] if with_family else said)
    family = _name(with_family["family"]) if with_family else ""
    if not name or with_family and not family:
        return None
    hint = "" if family else f"\nTo seat them with their family, write it like this: Add guest {name} from the Iyer family."
    to = f" to the {family} family" if family else ""
    return _ready("add_guest", f"I can add {name}{to} for you.", run("propose_add_guest", {"name": name, "family_name": family}), hint)


def _event(text: str, w: Wed, run: Run) -> Prepared:
    began = re.match(_ADD, text, re.I)
    if not began:
        return None
    day, rest = _day(text[began.end():], date.fromisoformat(w.wedding.startDate))
    times, rest = _times(rest)
    said_event = re.search(r"\b(?:event|function|ceremony)\b", rest, re.I)
    rest = re.sub(r"^\s*(?:event|function)\b(?:\s+(?:named|called))?|\s+(?:event|function)\W*$", "", rest, flags=re.I)
    name = _clean(rest)
    words = set(same.plain(name).split())
    other = words & {"at", "on", "for", "in", "with", "and", "to", "from", "guest", "guests", "table", "tables", "venue"}
    if not day or not (said_event or words & set(answers.KNOWN_EVENTS)) or other or not 2 <= len(name) <= 60 or re.search(r"[\d,;:!?@/]", name):
        return None
    name = name.title() if name == name.lower() else name
    again = any(same.plain(e.name) == same.plain(name) for e in w.events)
    args: Dict[str, Any] = {"name": name, "date": day.isoformat(), "expected_attendance": len(w.guests) or None}
    if times:
        args["start_time"], args["end_time"] = times
    return _ready("add_event", f"You already have an event called {name}. I can add another one." if again else f"I can add {name} for you.", run("propose_create_event", args))


def _remove(q: Question, key: str, run: Run) -> Prepared:
    if key != "delete_guest" or len(q.people) != 1 or q.events or q.group or "family" in q.has:
        return None
    return _ready(key, f"I can remove {q.people[0].name} for you.", run("propose_delete_guest", {"guest_name_or_id": q.people[0].guestId}))


def _plan(q: Question, w: Wed, key: str, run: Run) -> Prepared:
    if key != "make_plan" or q.people or q.group or q.missing_event or not w.events or not q.has <= {"keep", "add", "plan", "chair", "table", "guest", "event", "seated"}:
        return None
    on_page = next((e for e in w.events if e.eventId == w.page_event and re.search(r"/(seating|parking|plan)/?$", w.path)), None)
    event = q.events[0] if len(q.events) == 1 else on_page or (w.events[0] if len(w.events) == 1 else None)
    if event is None:
        return Reply(key, "For which event?", [], [f"Make the seating plan for {e.name}" for e in w.events]), None
    action = run("propose_seating_plan", {"event_name_or_id": event.eventId})
    if action and action.warnings:  # it would only fail
        return Reply(key, f"The seating plan for {event.name} cannot be made yet. {' '.join(action.warnings)}", [{"label": "Open Seating", "to": w.to("{s}", event)}], [answers.ASKS["add_table"]]), None
    return _ready(key, f"I can make the seating plan for {event.name}.", action)


# ── Before a wedding is opened ────────────────────────────────────────────────
def in_workspace(message: str, user: User, own: Optional[Reply]) -> Prepared:
    if user.role != "organizer" or _NOT.search(message):
        return None
    text = _POLITE.sub("", message.strip())
    if own and own.key == "sample_wedding" and re.match(_ADD, text, re.I):
        return _ready(own.key, "I can add a sample wedding with two events and 400 guests.", tools.execute_workspace_tool("propose_create_sample_wedding", {}, user)[1])
    day, rest = _day(text)
    asked = re.match(rf"{_ADD}(?:wedding|marriage)\s+(?:for|of|between)\s+(?P<names>.+)$", rest, re.I)
    names = re.sub(r"\s+(?:and|&|\+)\s+", " & ", _clean(asked["names"] if asked else rest), flags=re.I)
    two = re.fullmatch(r"[^\d,;:!?@/&]{2,40} & [^\d,;:!?@/&]{2,40}", names)
    strange = set(same.plain(names).split()) & (answers.EVERY_WORD - {"family"})
    if strange or not (asked or two and day) or not re.fullmatch(r"[^\d,;:!?@/]{2,80}", names):
        return None
    if not day:
        return Reply("add_wedding", f"When does the wedding start? Write the names and the date together, like this: {names}, 27 December {date.today().year + 1}"), None
    return _ready("add_wedding", f"I can add the wedding of {names} for you.", tools.execute_workspace_tool("propose_create_wedding", {"couple_names": names, "start_date": day.isoformat()}, user)[1])
