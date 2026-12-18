"""IDs carry their parents, so any ID says where its record lives.

    wedding  w1a2b3c4d5e
    event    w1a2b3c4d5e-e0011223344
    job      w1a2b3c4d5e-e0011223344-j99aabbccdd
"""
from __future__ import annotations

import re
import secrets
from datetime import datetime, timezone

_ID = re.compile(r"^w[0-9a-f]{10}(-[a-z][0-9a-f]{10,32}){0,2}$")


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def new_wedding_id() -> str:
    return "w" + secrets.token_hex(5)


def new_id(parent: str, kind: str) -> str:
    """kind is one letter: e=event, g=guest, v=venue, p=party (family), j=job, s=snapshot."""
    return f"{parent}-{kind}{secrets.token_hex(5)}"


def is_valid(value: str, kind: str = "") -> bool:
    if not _ID.match(value or ""):
        return False
    last = value.split("-")[-1]
    return last[0] == (kind or last[0])


def wedding_of(any_id: str) -> str:
    return any_id.split("-", 1)[0]


def event_of(job_id: str) -> str:
    return job_id.rsplit("-", 1)[0]
