"""The chatbot. It answers by itself where it can, and asks an AI service only for the rest."""
from __future__ import annotations

import json
import logging
import time
from dataclasses import replace
from typing import Any, Callable, Dict, List, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool

from ..access import current_user, found, our_wedding, stop
from ..assistant import answers, helper, llm, memory, orders, tools, voice
from ..models import (
    AssistantActionConfirmRequest,
    AssistantChatRequest,
    AssistantPendingAction,
    SpeakRequest,
    User,
    Wedding,
)
from ..repo import repo

router = APIRouter(prefix="/api", tags=["assistant"])
log = logging.getLogger("assistant")
MAX_TOOL_HOPS = 5
MAX_HISTORY_FOR_LLM = 10
WORKSPACE = tools.WORKSPACE_SCOPE
Execute = Callable[[str, Dict[str, Any]], Tuple[Dict[str, Any], Optional[AssistantPendingAction]]]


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
        "6. 'How do I' questions: call `get_steps` and give those steps. Never make up buttons or pages.\n"
        "7. Keep replies concise, structured, and helpful for families and wedding planners.\n\n"
        "DON'TS:\n"
        "1. NEVER invent or guess guest names, attendance counts, relationships, table numbers, or seating assignments.\n"
        "2. NEVER hide missing data or missing fields — if data is empty or required details (like an event date or guest name) are missing, clearly say so and ask one short clarifying question.\n"
        "3. NEVER claim a create, edit, delete, or seating optimization has been saved when `propose_*` returns `previewCreated: true` — tell the user to click 'Yes, do it' in the preview card.\n"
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
        "2. NEVER claim a wedding was created until the user clicks 'Yes, do it' in the preview card."
    )


# ── Finding an answer ─────────────────────────────────────────────────────────
def _ask_agent(messages: List[Dict[str, Any]], schemas: List[Dict[str, Any]], execute: Execute) -> Dict[str, Any]:
    """Lets the model look things up with our tools, and prepare changes for the organizer to approve."""
    started, trace, pending, text = time.monotonic(), [], None, ""
    for hop in range(MAX_TOOL_HOPS + 1):
        last = hop == MAX_TOOL_HOPS or time.monotonic() - started > llm.BUDGET
        res = llm.chat_completion(messages, None if last else schemas)
        if last or not res.tool_calls:
            text = res.content
            break
        messages.append({
            "role": "assistant", "content": res.content or "",
            "tool_calls": [{"id": c.id, "type": "function", "function": {"name": c.name, "arguments": json.dumps(c.arguments)}} for c in res.tool_calls],
        })
        for call in res.tool_calls:
            trace.append(call.name)
            try:
                result, proposed = execute(call.name, call.arguments)
            except HTTPException as err:
                result, proposed = {"error": err.detail["message"] if isinstance(err.detail, dict) else str(err.detail)}, None
            except Exception as err:  # the model sent something we cannot use: let it try again
                log.warning("tool %s failed: %s", call.name, type(err).__name__)
                result, proposed = {"error": "That did not work. Check what you sent, or ask the user."}, None
            pending = proposed or pending
            messages.append({"role": "tool", "tool_call_id": call.id, "name": call.name, "content": json.dumps(result, ensure_ascii=False)})
    return {"text": text or "Please look at the preview, or ask me something else.", "trace": list(dict.fromkeys(trace)), "pending": pending}


def _other_letters(text: str) -> bool:
    return any(c.isalpha() and ord(c) > 0x24F for c in text)


def _own_is_enough(own: Optional[answers.Reply], message: str, cfg: Dict[str, Any]) -> bool:
    if own is None:
        return False
    if cfg["configured"] and not cfg["onlyPicks"]:  # the model can do more: prepare a change, or answer in Tamil
        return own.sure and not own.order and (own.language != "en" or not _other_letters(message))
    return own.sure or own.key in answers.GUIDES


def _converse(scope: str, user: User, body: AssistantChatRequest, own: Optional[answers.Reply], usual: List[str], agent: Callable[[List[Dict[str, Any]]], Dict[str, Any]],
              pick: Callable[[], Optional[answers.Reply]], state: Dict[str, Any], context: Dict[str, Any], prepared: orders.Prepared) -> Dict[str, Any]:
    message, cfg = body.message.strip(), llm.active_config()
    reply, change = prepared or (own if _own_is_enough(own, message, cfg) else None, None)
    smart = None
    if reply is None and cfg["configured"] and memory.may_ask_ai(user.username):
        try:
            if cfg["onlyPicks"]:
                reply = pick()
            else:
                past = [{"role": m["role"], "content": m["content"]} for m in state["messages"][-MAX_HISTORY_FOR_LLM:]]
                smart = agent([*past, {"role": "user", "content": message}])
        except HTTPException:
            pass  # already in the log. Our own answers are still there
    if smart is None and reply is None:
        reply = own if own and (own.sure or own.key in answers.GUIDES) else answers.not_understood(own, usual)
    said = memory.make_message("user", message, language=body.preferredLanguage)
    if smart:
        answer = memory.make_message("assistant", smart["text"], language=body.preferredLanguage, tool_trace=smart["trace"], pending_action=smart["pending"])
        context.pop("lastAnswer", None)
    else:
        answer = memory.make_message("assistant", reply.text, language=reply.language, pending_action=change, links=reply.links, suggestions=reply.suggestions)
        context["lastAnswer"] = reply.key
    memory.save_state(scope, user.username, [*state["messages"], said, answer], context)
    return {"message": answer, "provider": cfg["provider"] if smart else "", "model": cfg["model"] if smart else "", "context": context}


def _confirm(scope: str, user: User, action_ref: str, approve: bool, apply: Callable[[AssistantPendingAction], Dict[str, Any]]) -> Dict[str, Any]:
    action = found(memory.take_action(scope, user.username, action_ref, approve), "preview")
    if not approve:
        return {"status": "cancelled", "summary": "Cancelled. Nothing was changed.", "action": memory.update_pending_action_status(scope, user.username, action, "cancelled")}
    try:
        outcome = apply(action)
    except Exception:
        memory.update_pending_action_status(scope, user.username, action, "pending")  # nothing was done, so it can be tried again
        raise
    return {"status": "approved", "action": memory.update_pending_action_status(scope, user.username, action, "approved"), **outcome}


def _welcome(reply: answers.Reply, usual: List[str]) -> Dict[str, Any]:
    return {"text": reply.text, "links": reply.links, "suggestions": usual}


# ── Before a wedding is opened ────────────────────────────────────────────────
@router.get("/assistant/history")
def workspace_assistant_history(user: User = Depends(current_user)) -> Dict[str, Any]:
    has_weddings = user.role == "organizer" and bool(repo.list_weddings(user.username))
    hello = answers.workspace_reply("next", user, answers.read("", [], []))
    return {**memory.load_state(WORKSPACE, user.username), "welcome": _welcome(hello, answers.starters(None, has_weddings))}


@router.delete("/assistant/history")
def clear_workspace_assistant_history(user: User = Depends(current_user)) -> Dict[str, bool]:
    memory.clear_state(WORKSPACE, user.username)
    return {"cleared": True}


@router.post("/assistant/chat")
def workspace_assistant_chat(body: AssistantChatRequest, user: User = Depends(current_user)) -> Dict[str, Any]:
    own, q = answers.find_in_workspace(body.message, user)

    def agent(messages: List[Dict[str, Any]]) -> Dict[str, Any]:
        system = {"role": "system", "content": _workspace_system_prompt(user, body.preferredLanguage)}
        return _ask_agent([system, *messages], tools.workspace_tool_schemas(user.role), lambda name, args: tools.execute_workspace_tool(name, args, user))

    def pick() -> Optional[answers.Reply]:
        key, _ = helper.pick(body.message, [], [])
        return answers.workspace_reply(key, user, q) if key else None

    return _converse(WORKSPACE, user, body, own, answers.starters(None), agent, pick, memory.load_state(WORKSPACE, user.username), {}, orders.in_workspace(body.message, user, own))


@router.post("/assistant/actions/{action_ref}/confirm")
def confirm_workspace_assistant_action(action_ref: str, body: AssistantActionConfirmRequest, user: User = Depends(current_user)) -> Dict[str, Any]:
    return _confirm(WORKSPACE, user, action_ref, body.approve, lambda action: tools.apply_workspace_action(action, user))


@router.get("/assistant/status")
def assistant_status(_: User = Depends(current_user)) -> Dict[str, Any]:
    cfg = llm.active_config()
    return {
        "configured": cfg["configured"],
        "canPrepare": cfg["configured"] and not cfg["onlyPicks"],  # changes for the organizer to approve, and answers in other languages
        "voiceConfigured": cfg["voice"],
    }


# ── Voice ─────────────────────────────────────────────────────────────────────
def _voice_allowed(user: User) -> None:
    if llm.active_config()["voice"] and not memory.may_ask_ai(user.username):
        raise stop(429, "That was a lot for one day. Please type your question instead.", "ENOUGH_TODAY")


@router.post("/assistant/transcribe")
async def transcribe_voice(request: Request, language: Optional[str] = None, user: User = Depends(current_user)) -> Dict[str, str]:
    raw = b""
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > voice.MAX_AUDIO_BYTES:
            raise stop(413, "That recording is too long. Please say it in a shorter way.", "AUDIO_TOO_LARGE")
    await run_in_threadpool(_voice_allowed, user)
    ct = request.headers.get("content-type", "audio/webm").split(";")[0].strip()
    ext = "mp4" if "mp4" in ct else "ogg" if "ogg" in ct else "wav" if "wav" in ct else "webm"
    return await run_in_threadpool(voice.transcribe_audio, raw, f"voice.{ext}", ct, language)  # everybody else would have to wait otherwise


@router.post("/assistant/speak")
def speak_reply(body: SpeakRequest, user: User = Depends(current_user)) -> Response:
    _voice_allowed(user)
    return Response(content=voice.synthesize_speech(body.text.strip()), media_type="audio/mpeg")


# ── In a wedding ──────────────────────────────────────────────────────────────
@router.get("/weddings/{wedding_id}/assistant/history")
def assistant_history(wedding: Wedding = Depends(our_wedding), user: User = Depends(current_user)) -> Dict[str, Any]:
    w = answers.Wed(wedding, user, None)
    return {**memory.load_state(wedding.weddingId, user.username), "welcome": _welcome(answers.next_step(w), answers.starters(w))}


@router.delete("/weddings/{wedding_id}/assistant/history")
def clear_assistant_history(wedding: Wedding = Depends(our_wedding), user: User = Depends(current_user)) -> Dict[str, bool]:
    memory.clear_state(wedding.weddingId, user.username)
    return {"cleared": True}


@router.post("/weddings/{wedding_id}/assistant/chat")
def assistant_chat(body: AssistantChatRequest, wedding: Wedding = Depends(our_wedding), user: User = Depends(current_user)) -> Dict[str, Any]:
    state = memory.load_state(wedding.weddingId, user.username)
    context: Dict[str, Any] = dict(state["context"])
    if body.eventId:
        context["lastEventId"] = body.eventId
    w = answers.Wed(wedding, user, body.eventId, body.currentPath or "")
    own, q = answers.find(body.message, w, context.get("lastAnswer", ""))

    def agent(messages: List[Dict[str, Any]]) -> Dict[str, Any]:
        system = {"role": "system", "content": _system_prompt(wedding, user, body.preferredLanguage, context)}
        return _ask_agent([system, *messages], tools.tool_schemas(user.role), lambda name, args: tools.execute_tool(name, args, wedding, user, context))

    def pick() -> Optional[answers.Reply]:
        key, event = helper.pick(body.message, w.guests, [e.name for e in w.events])
        return answers.reply(key, w, replace(q, events=[e for e in w.events if e.name == event] or q.events)) if key else None

    return _converse(wedding.weddingId, user, body, own, answers.starters(w), agent, pick, state, context, orders.in_wedding(body.message, w, q, own, context))


@router.post("/weddings/{wedding_id}/assistant/actions/{action_ref}/confirm")
def confirm_assistant_action(action_ref: str, body: AssistantActionConfirmRequest, wedding: Wedding = Depends(our_wedding), user: User = Depends(current_user)) -> Dict[str, Any]:
    return _confirm(wedding.weddingId, user, action_ref, body.approve, lambda action: tools.apply_pending_action(action, wedding, user))
