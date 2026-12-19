"""Isolated conversation memory, follow-up context, and pending approvals."""
from __future__ import annotations

import hashlib
import secrets
import time
from typing import Any, Dict, List, Optional

from .. import ids
from ..db import Row, Write
from ..models import AssistantMessage, AssistantPendingAction
from ..repo import repo

MAX_STORED_MESSAGES = 30
CHAT_TTL_SECONDS = 7 * 86400
ACTION_TTL_SECONDS = 30 * 60


def _pk(wedding_id: str, username: str) -> str:
    user_hash = hashlib.sha256(username.strip().lower().encode("utf-8")).hexdigest()[:16]
    return f"CHAT#{wedding_id}#{user_hash}"


def load_state(wedding_id: str, username: str) -> Dict[str, Any]:
    row = repo.table.get(_pk(wedding_id, username), "META")
    if not row:
        return {"messages": [], "context": {}}
    return {
        "messages": list(row.data.get("messages") or []),
        "context": dict(row.data.get("context") or {}),
    }


def save_state(
    wedding_id: str,
    username: str,
    messages: List[Dict[str, Any]],
    context: Dict[str, Any],
) -> None:
    trimmed = messages[-MAX_STORED_MESSAGES:]
    repo.table.write(
        [
            Write(
                Row(
                    _pk(wedding_id, username),
                    "META",
                    {"messages": trimmed, "context": context},
                    ttl=int(time.time()) + CHAT_TTL_SECONDS,
                )
            )
        ]
    )


def clear_state(wedding_id: str, username: str) -> None:
    pk = _pk(wedding_id, username)
    rows = repo.table.query(pk)
    if rows:
        repo.table.delete_many([(r.pk, r.sk) for r in rows])


def save_pending_action(
    wedding_id: str,
    username: str,
    action: AssistantPendingAction,
) -> AssistantPendingAction:
    repo.table.write(
        [
            Write(
                Row(
                    _pk(wedding_id, username),
                    f"ACT#{action.actionId}",
                    action.model_dump(),
                    ttl=action.expiresAt + 3600,
                )
            )
        ]
    )
    return action


def new_pending_action(
    kind: str,
    risk: str,
    title: str,
    summary: str,
    payload: Dict[str, Any],
    impact: Optional[List[str]] = None,
    warnings: Optional[List[str]] = None,
) -> AssistantPendingAction:
    now = int(time.time())
    return AssistantPendingAction(
        actionId=f"act_{secrets.token_hex(6)}",
        kind=kind,  # type: ignore[arg-type]
        risk=risk,  # type: ignore[arg-type]
        title=title,
        summary=summary,
        impact=impact or [],
        warnings=warnings or [],
        payload=payload,
        status="pending",
        createdAt=ids.now_iso(),
        expiresAt=now + ACTION_TTL_SECONDS,
    )


def get_pending_action(
    wedding_id: str, username: str, action_id: str
) -> Optional[AssistantPendingAction]:
    row = repo.table.get(_pk(wedding_id, username), f"ACT#{action_id}")
    if not row:
        return None
    return AssistantPendingAction(**row.data)


def update_pending_action_status(
    wedding_id: str,
    username: str,
    action: AssistantPendingAction,
    new_status: str,
) -> AssistantPendingAction:
    updated = action.model_copy(update={"status": new_status})
    repo.table.write(
        [
            Write(
                Row(
                    _pk(wedding_id, username),
                    f"ACT#{action.actionId}",
                    updated.model_dump(),
                    ttl=int(time.time()) + 3600,
                )
            )
        ]
    )
    # Also refresh any embedded action inside stored messages
    state = load_state(wedding_id, username)
    changed = False
    for msg in state["messages"]:
        pa = msg.get("pendingAction")
        if pa and pa.get("actionId") == action.actionId:
            msg["pendingAction"] = updated.model_dump()
            changed = True
    if changed:
        save_state(wedding_id, username, state["messages"], state["context"])
    return updated


def make_message(
    role: str,
    content: str,
    language: str = "auto",
    tool_trace: Optional[List[str]] = None,
    pending_action: Optional[AssistantPendingAction] = None,
) -> Dict[str, Any]:
    return AssistantMessage(
        id=f"msg_{secrets.token_hex(6)}",
        role=role,  # type: ignore[arg-type]
        content=content,
        language=language,
        toolTrace=tool_trace or [],
        pendingAction=pending_action,
        createdAt=ids.now_iso(),
    ).model_dump()
