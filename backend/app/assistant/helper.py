"""The free AI helper: it only says which of our own answers fits a question.

Used with a free service such as Qwen on Groq. These allow few questions a day and few words a minute, and they are
outside our control, so nothing about the wedding is sent: only the question, with guest names and numbers hidden.
"""
from __future__ import annotations

import json
import re
from typing import Iterable, Optional, Tuple

from .. import same
from ..models import Guest
from . import answers, llm

THINKING = re.compile(r"<think>.*?(</think>|$)", re.S)


def hide_names(message: str, guests: Iterable[Guest]) -> str:
    """ "Is Meera Iyer vegetarian? Call 98400 12345" becomes "Is [guest] vegetarian? Call [number]"."""
    names = {w for g in guests for w in same.plain(f"{g.name} {g.familyGroupName or ''}").split() if len(w) > 1} - answers.FILLER - answers.EVERY_WORD
    words = ["[guest]" if set(same.plain(w).split()) & names else w for w in message.split()]
    text = " ".join(w for i, w in enumerate(words) if w != "[guest]" or i == 0 or words[i - 1] != "[guest]")
    return re.sub(r"\S+@\S+", "[email]", re.sub(r"\+?\d[\d\s-]{5,}\d", "[number]", text))


def pick(message: str, guests: Iterable[Guest], events: Iterable[str]) -> Tuple[str, Optional[str]]:
    """The key of one of our answers, or "", and the event it is about."""
    names = list(events)
    choices = "\n".join(f"{key}: {ask}" for key, ask in answers.ASKS.items())
    system = (
        "You sort questions for a wedding planning website. The question can be in any language. "
        "Choose the one line below that answers exactly what was asked. If none does, choose none.\n\n"
        f"{choices}\nnone: anything else\n\nEvents: {', '.join(names) or 'none'}\n\n"
        'Answer only with JSON: {"answer": "<word before the colon>", "event": "<event name or empty>"}'
    )
    result = llm.chat_completion([{"role": "system", "content": system}, {"role": "user", "content": hide_names(message, guests)}], None)
    found = re.search(r"\{.*?\}", THINKING.sub("", result.content), re.S)
    try:
        data = json.loads(found.group()) if found else {}
    except ValueError:
        data = {}
    key, event = str(data.get("answer") or ""), str(data.get("event") or "")
    return (key if key in answers.ASKS else ""), next((n for n in names if same.plain(n) == same.plain(event)), None)
