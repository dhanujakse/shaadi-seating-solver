"""Multilingual AI wedding assistant API endpoints and tool orchestration."""
from __future__ import annotations

import json
import logging
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, Request, Response

from ..access import current_user, found, our_wedding, stop
from ..assistant import engine, llm, memory, tools, voice
from ..models import (
    AssistantActionConfirmRequest,
    AssistantChatRequest,
    AssistantPendingAction,
    User,
    Wedding,
)
from ..repo import repo

router = APIRouter(prefix="/api", tags=["assistant"])
log = logging.getLogger("assistant")
MAX_TOOL_HOPS = 5
MAX_HISTORY_FOR_LLM = 10


def _system_prompt(
    wedding: Wedding,
    user: User,
    preferred_language: str,
    context: Dict[str, Any],
) -> str:
    events = repo.list_events(wedding.weddingId)
    event_list = ", ".join(f"{e.name} ({e.date})" for e in events) or "None yet"
    groups = ", ".join(wedding.customGroupLabels) or "None"
    lang_label = llm.SUPPORTED_LANGUAGES.get(preferred_language, "Auto-detect")
    lang_rule = (
        "Respond in the exact language (and script/style, including Tamil-English or Hindi-English code-mixing) "
        "used in the user's latest message."
        if preferred_language == "auto"
        else f"Respond clearly in {lang_label}."
    )
    ctx_parts = []
    if context.get("lastEventId"):
        ev_name = next((e.name for e in events if e.eventId == context["lastEventId"]), context["lastEventId"])
        ctx_parts.append(f"activeEvent={ev_name}")
    if context.get("lastGroupFilter"):
        ctx_parts.append(f"activeGroupFilter={context['lastGroupFilter']}")
    ctx_str = ", ".join(ctx_parts) or "none"

    return (
        "You are Ask AI, the intelligent, warm, concise multilingual wedding coordination partner for VivahSthan.\n"
        f"Current wedding: '{wedding.name}' (Couple/Family: {wedding.coupleOrFamilyNames or 'N/A'}).\n"
        f"Available events: {event_list}.\n"
        f"Guest groups/sides in this wedding: {groups}.\n"
        f"Signed-in user role: {user.role}.\n"
        f"Recent conversation context: {ctx_str}.\n\n"
        "DO'S:\n"
        f"1. Language: {lang_rule} Ask clarifying questions in that same language.\n"
        "2. Fresh live data: ALWAYS call backend read tools (`get_events`, `get_event_guest_summary`, `search_guests`, `get_family_relationships`, `get_seating_summary`, `get_parking_summary`, `find_duplicate_guests`, `explain_guest_seat`) to check the live database on every question — never rely on stale numbers from earlier chat turns.\n"
        "3. Proper names: Preserve guest names, family names, venue names, and event names exactly as stored — never translate proper names.\n"
        "4. Create & act when asked: When the user asks you to create an event, venue, or guest, update attendance/details, delete a guest, or arrange/re-optimize seating, use the `propose_*` tools so the app builds a live validated preview card.\n"
        "5. Resolve follow-up context ('them', 'that event', 'bride's side', 'their family') using recent context and fresh tool queries.\n"
        "6. Keep replies concise, structured, and helpful for families and wedding planners.\n\n"
        "DON'TS:\n"
        "1. NEVER invent or guess guest names, attendance counts, relationships, table numbers, or seating assignments.\n"
        "2. NEVER hide missing data or missing fields — if data is empty or required details (like an event date or guest name) are missing, clearly say so and ask one short clarifying question.\n"
        "3. NEVER claim a create, edit, delete, or seating optimization has been saved when `propose_*` returns `previewCreated: true` — tell the user to click Approve & Apply in the preview card.\n"
        "4. NEVER try to compute seating assignments yourself; translate preferences/rules into `propose_seating_plan` so the OR-Tools solver computes valid seats."
    )


def _workspace_system_prompt(user: User, preferred_language: str) -> str:
    weddings = (
        repo.list_weddings(user.username)
        if user.role == "organizer"
        else ([repo.get_wedding(user.weddingId)] if user.weddingId and repo.get_wedding(user.weddingId) else [])
    )
    w_names = ", ".join(w.name for w in weddings if w is not None) or "None created yet"
    lang_label = llm.SUPPORTED_LANGUAGES.get(preferred_language, "Auto-detect")
    lang_rule = (
        "Respond in the exact language used in the user's latest message."
        if preferred_language == "auto"
        else f"Respond clearly in {lang_label}."
    )
    return (
        "You are Ask AI, VivahSthan's warm, specialized wedding planning concierge.\n"
        f"Signed-in user: {user.name} (role={user.role}).\n"
        f"User's existing weddings: {w_names}.\n\n"
        "DO'S:\n"
        f"1. Language: {lang_rule}\n"
        "2. Always call `list_my_weddings` when the user asks about their weddings.\n"
        "3. When they have no wedding yet or ask you to create one, call `propose_create_wedding` (ask for couple names and date if missing) or `propose_create_sample_wedding`.\n"
        "4. Keep replies warm, clear, and concise.\n\n"
        "DON'TS:\n"
        "1. NEVER invent wedding names, dates, or guest counts.\n"
        "2. NEVER claim a wedding was created until the user clicks Approve & Apply in the preview card."
    )


@router.get("/assistant/history")
def workspace_assistant_history(user: User = Depends(current_user)) -> Dict[str, Any]:
    state = memory.load_state(tools.WORKSPACE_SCOPE, user.username)
    return {"messages": state["messages"], "context": state["context"]}


@router.delete("/assistant/history")
def clear_workspace_assistant_history(user: User = Depends(current_user)) -> Dict[str, bool]:
    memory.clear_state(tools.WORKSPACE_SCOPE, user.username)
    return {"cleared": True}


@router.post("/assistant/chat")
def workspace_assistant_chat(
    body: AssistantChatRequest,
    user: User = Depends(current_user),
) -> Dict[str, Any]:
    state = memory.load_state(tools.WORKSPACE_SCOPE, user.username)
    context: Dict[str, Any] = dict(state.get("context") or {})
    llm_messages: List[Dict[str, Any]] = [
        {"role": "system", "content": _workspace_system_prompt(user, body.preferredLanguage)}
    ]
    for prev in state["messages"][-MAX_HISTORY_FOR_LLM:]:
        llm_messages.append({"role": prev["role"], "content": prev["content"]})
    llm_messages.append({"role": "user", "content": body.message.strip()})

    cfg = llm.active_config()
    tool_trace: List[str] = []
    pending_action: Optional[AssistantPendingAction] = None
    last_provider = cfg["provider"]
    last_model = cfg["model"]
    reply_text = ""

    if cfg["provider"] == "builtin":
        reply_text, tool_trace, pending_action = engine.answer_workspace(
            body.message.strip(), user, context, body.preferredLanguage, body.currentPath
        )
    else:
        schemas = tools.workspace_tool_schemas(user.role)
        for _ in range(MAX_TOOL_HOPS):
            res = llm.chat_completion(llm_messages, schemas)
            last_provider = res.provider
            last_model = res.model
            if not res.tool_calls:
                reply_text = res.content
                break
            llm_messages.append(
                {
                    "role": "assistant",
                    "content": res.content or "",
                    "tool_calls": [
                        {
                            "id": tc.id,
                            "type": "function",
                            "function": {"name": tc.name, "arguments": json.dumps(tc.arguments)},
                        }
                        for tc in res.tool_calls
                    ],
                }
            )
            for tc in res.tool_calls:
                tool_trace.append(tc.name)
                try:
                    result, proposed = tools.execute_workspace_tool(tc.name, tc.arguments, user)
                except Exception as exc:
                    result = {"error": getattr(exc, "detail", {}).get("message", str(exc)) if hasattr(exc, "detail") else str(exc)}
                    proposed = None
                if proposed is not None:
                    pending_action = proposed
                llm_messages.append(
                    {
                        "role": "tool",
                        "tool_call_id": tc.id,
                        "name": tc.name,
                        "content": json.dumps(result, ensure_ascii=False),
                    }
                )
        else:
            final = llm.chat_completion(llm_messages, None)
            reply_text = final.content
            last_provider = final.provider
            last_model = final.model

    if not reply_text:
        reply_text = "I checked your workspace. You can ask to create a new wedding or open a sample wedding!"

    user_msg = memory.make_message("user", body.message.strip(), language=body.preferredLanguage)
    assistant_msg = memory.make_message(
        "assistant",
        reply_text,
        language=body.preferredLanguage,
        tool_trace=list(dict.fromkeys(tool_trace)),
        pending_action=pending_action,
    )
    memory.save_state(tools.WORKSPACE_SCOPE, user.username, [*state["messages"], user_msg, assistant_msg], context)
    return {"message": assistant_msg, "provider": last_provider, "model": last_model, "context": context}


@router.post("/assistant/actions/{action_ref}/confirm")
def confirm_workspace_assistant_action(
    action_ref: str,
    body: AssistantActionConfirmRequest,
    user: User = Depends(current_user),
) -> Dict[str, Any]:
    action = found(memory.get_pending_action(tools.WORKSPACE_SCOPE, user.username, action_ref), "action")
    if action.status != "pending":
        raise stop(409, f"This action was already {action.status}.", "ALREADY_HANDLED")
    if not body.approve:
        updated = memory.update_pending_action_status(tools.WORKSPACE_SCOPE, user.username, action, "cancelled")
        return {"status": "cancelled", "summary": "Cancelled — no wedding was created.", "action": updated}
    outcome = tools.apply_workspace_action(action, user)
    updated = memory.update_pending_action_status(tools.WORKSPACE_SCOPE, user.username, action, "approved")
    return {"status": "approved", "action": updated, **outcome}


@router.get("/assistant/status")
def assistant_status(_: User = Depends(current_user)) -> Dict[str, Any]:
    cfg = llm.active_config()
    return {
        "configured": cfg["configured"],
        "provider": cfg["provider"],
        "model": cfg["model"],
        "voiceConfigured": cfg["provider"] == "openai" and cfg["configured"],
        "languages": [
            {"code": code, "label": label}
            for code, label in llm.SUPPORTED_LANGUAGES.items()
        ],
    }


@router.post("/assistant/transcribe")
async def transcribe_voice(
    request: Request,
    language: Optional[str] = None,
    _: User = Depends(current_user),
) -> Dict[str, str]:
    raw = b""
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > voice.MAX_AUDIO_BYTES:
            raise stop(413, "Audio clip is too large (max 10 MB).", "AUDIO_TOO_LARGE")
    ct = request.headers.get("content-type", "audio/webm").split(";")[0].strip()
    ext = "mp4" if "mp4" in ct else "ogg" if "ogg" in ct else "wav" if "wav" in ct else "webm"
    return voice.transcribe_audio(raw, f"voice.{ext}", ct, language)


@router.post("/assistant/speak")
async def speak_reply(
    request: Request,
    _: User = Depends(current_user),
) -> Response:
    data = await request.json()
    text = str((data or {}).get("text") or "").strip()
    audio = voice.synthesize_speech(text)
    return Response(content=audio, media_type="audio/mpeg")


@router.get("/weddings/{wedding_id}/assistant/history")
def assistant_history(
    wedding: Wedding = Depends(our_wedding),
    user: User = Depends(current_user),
) -> Dict[str, Any]:
    state = memory.load_state(wedding.weddingId, user.username)
    return {"messages": state["messages"], "context": state["context"]}


@router.delete("/weddings/{wedding_id}/assistant/history")
def clear_assistant_history(
    wedding: Wedding = Depends(our_wedding),
    user: User = Depends(current_user),
) -> Dict[str, bool]:
    memory.clear_state(wedding.weddingId, user.username)
    return {"cleared": True}


@router.post("/weddings/{wedding_id}/assistant/chat")
def assistant_chat(
    body: AssistantChatRequest,
    wedding: Wedding = Depends(our_wedding),
    user: User = Depends(current_user),
) -> Dict[str, Any]:
    state = memory.load_state(wedding.weddingId, user.username)
    context: Dict[str, Any] = dict(state.get("context") or {})
    if body.eventId:
        context["lastEventId"] = body.eventId

    llm_messages: List[Dict[str, Any]] = [
        {"role": "system", "content": _system_prompt(wedding, user, body.preferredLanguage, context)}
    ]
    for prev in state["messages"][-MAX_HISTORY_FOR_LLM:]:
        llm_messages.append({"role": prev["role"], "content": prev["content"]})
    llm_messages.append({"role": "user", "content": body.message.strip()})

    cfg = llm.active_config()
    tool_trace: List[str] = []
    pending_action: Optional[AssistantPendingAction] = None
    last_provider = cfg["provider"]
    last_model = cfg["model"]
    reply_text = ""

    if cfg["provider"] == "builtin":
        reply_text, tool_trace, pending_action = engine.answer_wedding(
            body.message.strip(), wedding, user, context, body.preferredLanguage, body.currentPath
        )
    else:
        schemas = tools.tool_schemas(user.role)
        for _ in range(MAX_TOOL_HOPS):
            res = llm.chat_completion(llm_messages, schemas)
            last_provider = res.provider
            last_model = res.model
            if not res.tool_calls:
                reply_text = res.content
                break

            # Append assistant message with tool_calls for the next hop
            llm_messages.append(
                {
                    "role": "assistant",
                    "content": res.content or "",
                    "tool_calls": [
                        {
                            "id": tc.id,
                            "type": "function",
                            "function": {
                                "name": tc.name,
                                "arguments": json.dumps(tc.arguments),
                            },
                        }
                        for tc in res.tool_calls
                    ],
                }
            )

            for tc in res.tool_calls:
                tool_trace.append(tc.name)
                try:
                    result, proposed = tools.execute_tool(tc.name, tc.arguments, wedding, user, context)
                except Exception as exc:
                    log.warning("assistant tool %s failed: %s", tc.name, exc)
                    result = {"error": getattr(exc, "detail", {}).get("message", str(exc)) if hasattr(exc, "detail") else str(exc)}
                    proposed = None
                if proposed is not None:
                    pending_action = proposed
                llm_messages.append(
                    {
                        "role": "tool",
                        "tool_call_id": tc.id,
                        "name": tc.name,
                        "content": json.dumps(result, ensure_ascii=False),
                    }
                )
        else:
            final = llm.chat_completion(llm_messages, None)
            reply_text = final.content
            last_provider = final.provider
            last_model = final.model

    if not reply_text:
        reply_text = "I retrieved the latest wedding details, please review the preview or ask a follow-up question."

    user_msg = memory.make_message("user", body.message.strip(), language=body.preferredLanguage)
    assistant_msg = memory.make_message(
        "assistant",
        reply_text,
        language=body.preferredLanguage,
        tool_trace=list(dict.fromkeys(tool_trace)),
        pending_action=pending_action,
    )
    updated_messages = [*state["messages"], user_msg, assistant_msg]
    memory.save_state(wedding.weddingId, user.username, updated_messages, context)

    return {
        "message": assistant_msg,
        "provider": last_provider,
        "model": last_model,
        "context": context,
    }


@router.post("/weddings/{wedding_id}/assistant/actions/{action_ref}/confirm")
def confirm_assistant_action(
    action_ref: str,
    body: AssistantActionConfirmRequest,
    wedding: Wedding = Depends(our_wedding),
    user: User = Depends(current_user),
) -> Dict[str, Any]:
    action = found(memory.get_pending_action(wedding.weddingId, user.username, action_ref), "action")
    if action.status != "pending":
        raise stop(409, f"This action was already {action.status}.", "ALREADY_HANDLED")

    if not body.approve:
        updated = memory.update_pending_action_status(wedding.weddingId, user.username, action, "cancelled")
        return {"status": "cancelled", "summary": "Cancelled — no changes were saved.", "action": updated}

    outcome = tools.apply_pending_action(action, wedding, user)
    updated = memory.update_pending_action_status(wedding.weddingId, user.username, action, "approved")
    return {
        "status": "approved",
        "action": updated,
        **outcome,
    }
