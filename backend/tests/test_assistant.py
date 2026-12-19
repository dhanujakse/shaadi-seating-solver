from __future__ import annotations

import json
import os
from typing import Any, Dict, List, Optional

import pytest
from fastapi.testclient import TestClient

from app.assistant import llm, voice
from app.main import app


@pytest.fixture()
def client():
    orig_chat = llm.chat_completion
    orig_transcribe = voice.transcribe_audio
    orig_speak = voice.synthesize_speech
    os.environ["RUN_JOBS_INLINE"] = "1"
    os.environ.pop("OPENAI_API_KEY", None)
    os.environ["LLM_PROVIDER"] = "openai"
    try:
        yield TestClient(app)
    finally:
        llm.chat_completion = orig_chat
        voice.transcribe_audio = orig_transcribe
        voice.synthesize_speech = orig_speak
        os.environ.pop("RUN_JOBS_INLINE", None)


def _register_and_seed(client: TestClient, email: str) -> Dict[str, Any]:
    pw = "Vivah@2026!Secure"
    reg = client.post(
        "/api/auth/register",
        json={"fullName": "Kavya Menon", "email": email, "password": pw},
    )
    assert reg.status_code == 201
    token = reg.json()["token"]
    hdrs = {"Authorization": f"Bearer {token}"}
    wedding = client.post("/api/weddings/sample", headers=hdrs).json()
    return {"headers": hdrs, "wedding": wedding}


def test_assistant_auth_missing_key_and_cross_wedding_isolation(client: TestClient):
    s1 = _register_and_seed(client, "owner1@example.com")
    s2 = _register_and_seed(client, "owner2@example.com")
    wid1 = s1["wedding"]["weddingId"]

    # Unauthenticated blocked
    assert (
        client.post(
            f"/api/weddings/{wid1}/assistant/chat",
            json={"message": "Hello"},
        ).status_code
        == 401
    )

    # Cross-wedding blocked (404 per access.py)
    assert (
        client.post(
            f"/api/weddings/{wid1}/assistant/chat",
            headers=s2["headers"],
            json={"message": "Show guests"},
        ).status_code
        == 404
    )

    # Without OPENAI_API_KEY, status reports unconfigured and chat returns honest 503
    status = client.get("/api/assistant/status", headers=s1["headers"])
    assert status.status_code == 200
    assert status.json()["configured"] is False

    chat = client.post(
        f"/api/weddings/{wid1}/assistant/chat",
        headers=s1["headers"],
        json={"message": "How many guests confirmed?"},
    )
    assert chat.status_code == 503
    assert chat.json()["code"] == "LLM_OFF"


def test_tamil_query_followup_and_couple_redaction(client: TestClient):
    s = _register_and_seed(client, "tamil@example.com")
    wid = s["wedding"]["weddingId"]
    hdrs = s["headers"]

    events = client.get(f"/api/weddings/{wid}/events", headers=hdrs).json()
    target_event = events[0]["name"]

    # Stub LLM to perform multi-hop tool calling against real DB
    seen_tool_results: List[Dict[str, Any]] = []

    def fake_llm(messages: List[Dict[str, Any]], tools: Optional[List[Dict[str, Any]]]) -> llm.LlmResult:
        last = messages[-1]
        if last["role"] == "user":
            if "bride" in last["content"].lower():
                return llm.LlmResult(
                    content="",
                    tool_calls=[
                        llm.ToolCall(
                            id="tc_2",
                            name="get_event_guest_summary",
                            arguments={"group_filter": "Bride's side"},
                        )
                    ],
                )
            return llm.LlmResult(
                content="",
                tool_calls=[
                    llm.ToolCall(
                        id="tc_1",
                        name="get_event_guest_summary",
                        arguments={"event_name_or_id": target_event},
                    )
                ],
            )
        payload = json.loads(last["content"])
        seen_tool_results.append(payload)
        confirmed = payload["confirmed"]
        if payload.get("groupFilter"):
            return llm.LlmResult(content=f"{target_event}: {payload['groupFilter']} has {confirmed} confirmed guests.")
        return llm.LlmResult(content=f"{target_event}-க்கு {confirmed} விருந்தினர்கள் confirm செய்துள்ளனர்.")

    llm.chat_completion = fake_llm

    res1 = client.post(
        f"/api/weddings/{wid}/assistant/chat",
        headers=hdrs,
        json={"message": "என்னோட reception-க்கு எத்தனை பேர் confirm பண்ணிருக்காங்க?", "preferredLanguage": "ta"},
    )
    assert res1.status_code == 200
    assert "confirm" in res1.json()["message"]["content"]
    assert res1.json()["message"]["toolTrace"] == ["get_event_guest_summary"]
    assert seen_tool_results[0]["confirmed"] > 0

    # Follow-up question relies on context.lastEventId without re-naming event
    res2 = client.post(
        f"/api/weddings/{wid}/assistant/chat",
        headers=hdrs,
        json={"message": "How many are from the bride's side?", "preferredLanguage": "en"},
    )
    assert res2.status_code == 200
    assert seen_tool_results[1]["event"]["name"] == target_event
    assert seen_tool_results[1]["groupFilter"] == "Bride's side"

    # Couple login cannot see organizer-only mutation tools
    couple_creds = client.post(
        f"/api/weddings/{wid}/couple-login",
        headers=hdrs,
        json={"username": "arjun.meera"},
    ).json()
    couple_login = client.post(
        "/api/auth/login",
        json={"username": couple_creds["username"], "password": couple_creds["passcode"]},
    ).json()
    couple_hdrs = {"Authorization": f"Bearer {couple_login['token']}"}

    captured_tool_names: List[str] = []

    def inspect_couple_tools(_: List[Dict[str, Any]], tools: Optional[List[Dict[str, Any]]]) -> llm.LlmResult:
        captured_tool_names.extend([t["function"]["name"] for t in (tools or [])])
        return llm.LlmResult(content="Here is your published wedding summary.")

    llm.chat_completion = inspect_couple_tools
    c_res = client.post(
        f"/api/weddings/{wid}/assistant/chat",
        headers=couple_hdrs,
        json={"message": "What events do we have?"},
    )
    assert c_res.status_code == 200
    assert "propose_delete_guest" not in captured_tool_names
    assert "find_duplicate_guests" not in captured_tool_names


def test_assistant_preview_confirm_seating_and_safe_delete(client: TestClient):
    s = _register_and_seed(client, "planner@example.com")
    wid = s["wedding"]["weddingId"]
    hdrs = s["headers"]
    events = client.get(f"/api/weddings/{wid}/events", headers=hdrs).json()
    ev_id = events[0]["eventId"]
    guests = client.get(f"/api/weddings/{wid}/guests", headers=hdrs).json()
    elderly_before = [g for g in guests if g["ageCategory"] == "elderly"]
    assert elderly_before, "Sample wedding must include elderly guests"

    def seating_llm(messages: List[Dict[str, Any]], _: Optional[List[Dict[str, Any]]]) -> llm.LlmResult:
        last = messages[-1]
        if last["role"] == "user":
            if "delete" in last["content"].lower():
                return llm.LlmResult(
                    content="",
                    tool_calls=[
                        llm.ToolCall(
                            id="tc_del",
                            name="propose_delete_guest",
                            arguments={"guest_name_or_id": guests[0]["guestId"]},
                        )
                    ],
                )
            return llm.ToolCall and llm.LlmResult(
                content="",
                tool_calls=[
                    llm.ToolCall(
                        id="tc_seat",
                        name="propose_seating_plan",
                        arguments={
                            "event_name_or_id": ev_id,
                            "instruction_summary": "Keep elderly guests near the entrance and optimize seating.",
                            "keep_elderly_near_entrance": True,
                            "preserve_existing": True,
                        },
                    )
                ],
            )
        return llm.LlmResult(content="Preview ready — click Approve & Apply to run the optimizer.")

    llm.chat_completion = seating_llm

    # 1. Request seating change -> creates preview card WITHOUT modifying DB yet
    r1 = client.post(
        f"/api/weddings/{wid}/assistant/chat",
        headers=hdrs,
        json={"message": "Keep elderly guests near the entrance."},
    )
    assert r1.status_code == 200
    action = r1.json()["message"]["pendingAction"]
    assert action["kind"] == "seating_plan"
    assert action["status"] == "pending"

    # Confirm DB not mutated yet
    guests_still = client.get(f"/api/weddings/{wid}/guests", headers=hdrs).json()
    assert [g["comfortPreferences"]["preferNearEntrance"] for g in guests_still if g["ageCategory"] == "elderly"] == [
        g["comfortPreferences"]["preferNearEntrance"] for g in elderly_before
    ]

    # 2. Approve seating action -> updates preferences + starts deterministic OR-Tools job
    confirm = client.post(
        f"/api/weddings/{wid}/assistant/actions/{action['actionId']}/confirm",
        headers=hdrs,
        json={"approve": True},
    )
    assert confirm.status_code == 200
    assert confirm.json()["status"] == "approved"
    assert confirm.json()["jobId"]

    guests_after = client.get(f"/api/weddings/{wid}/guests", headers=hdrs).json()
    assert all(
        g["comfortPreferences"]["preferNearEntrance"] is True
        for g in guests_after
        if g["ageCategory"] == "elderly"
    )

    # 3. High-risk delete cancelled -> guest remains intact
    r_del = client.post(
        f"/api/weddings/{wid}/assistant/chat",
        headers=hdrs,
        json={"message": f"Delete guest {guests[0]['name']}"},
    )
    del_action = r_del.json()["message"]["pendingAction"]
    assert del_action["risk"] == "high"
    cancel = client.post(
        f"/api/weddings/{wid}/assistant/actions/{del_action['actionId']}/confirm",
        headers=hdrs,
        json={"approve": False},
    )
    assert cancel.status_code == 200
    assert cancel.json()["status"] == "cancelled"
    assert any(
        g["guestId"] == guests[0]["guestId"]
        for g in client.get(f"/api/weddings/{wid}/guests", headers=hdrs).json()
    )


def test_workspace_level_create_wedding_when_no_data(client: TestClient):
    reg = client.post(
        "/api/auth/register",
        json={"fullName": "Vikram Rao", "email": "vikram@example.com", "password": "Vivah@2026!Secure"},
    )
    hdrs = {"Authorization": f"Bearer {reg.json()['token']}"}

    def create_llm(messages: List[Dict[str, Any]], _: Optional[List[Dict[str, Any]]]) -> llm.LlmResult:
        last = messages[-1]
        if last["role"] == "user":
            return llm.LlmResult(
                content="",
                tool_calls=[
                    llm.ToolCall(
                        id="tc_cw",
                        name="propose_create_wedding",
                        arguments={"couple_names": "Arjun & Meera", "start_date": "2026-12-27"},
                    )
                ],
            )
        return llm.LlmResult(content="I prepared a preview to create Arjun & Meera wedding.")

    llm.chat_completion = create_llm
    res = client.post("/api/assistant/chat", headers=hdrs, json={"message": "Create a wedding for Arjun & Meera"})
    assert res.status_code == 200
    act = res.json()["message"]["pendingAction"]
    assert act["kind"] == "create_wedding"

    approved = client.post(
        f"/api/assistant/actions/{act['actionId']}/confirm",
        headers=hdrs,
        json={"approve": True},
    )
    assert approved.status_code == 200
    new_wid = approved.json()["createdWeddingId"]
    weddings = client.get("/api/weddings", headers=hdrs).json()
    assert any(w["weddingId"] == new_wid for w in weddings)


def test_voice_transcribe_and_speak_multilingual(client: TestClient):
    assert client.post("/api/assistant/transcribe", content=b"123").status_code == 401

    reg = client.post(
        "/api/auth/register",
        json={"fullName": "Meera", "email": "voice@example.com", "password": "Vivah@2026!Secure"},
    )
    hdrs = {"Authorization": f"Bearer {reg.json()['token']}"}

    # Unconfigured OpenAI key -> honest 503
    no_key = client.post(
        "/api/assistant/transcribe",
        headers={**hdrs, "Content-Type": "audio/webm"},
        content=b"fake-audio-bytes",
    )
    assert no_key.status_code == 503

    # Mocked multilingual STT (Tamil / Hindi / English) and TTS
    voice.transcribe_audio = lambda raw, fn, ct, hint: {
        "text": "என்னோட reception-க்கு எத்தனை பேர் confirm பண்ணிருக்காங்க?",
        "language": hint or "ta",
    }
    voice.synthesize_speech = lambda text: b"ID3mockmp3bytes"

    ok_stt = client.post(
        "/api/assistant/transcribe?language=ta",
        headers={**hdrs, "Content-Type": "audio/webm"},
        content=b"fake-audio-bytes",
    )
    assert ok_stt.status_code == 200
    assert "reception" in ok_stt.json()["text"]
    assert ok_stt.json()["language"] == "ta"

    ok_tts = client.post(
        "/api/assistant/speak",
        headers=hdrs,
        json={"text": "रिसेप्शन में 120 मेहमान कन्फर्म हैं।"},
    )
    assert ok_tts.status_code == 200
    assert ok_tts.headers["content-type"].startswith("audio/mpeg")
    assert ok_tts.content == b"ID3mockmp3bytes"


def test_builtin_no_ai_knowledge_plan_multilingual_and_create(client: TestClient):
    os.environ["LLM_PROVIDER"] = "builtin"
    s = _register_and_seed(client, "noai@example.com")
    wid = s["wedding"]["weddingId"]
    hdrs = s["headers"]

    # Built-in status is configured=True without any API key
    st = client.get("/api/assistant/status", headers=hdrs)
    assert st.status_code == 200
    assert st.json()["provider"] == "builtin"
    assert st.json()["configured"] is True

    # 1. Context-aware How-It-Works / Next-step reply
    how = client.post(
        f"/api/weddings/{wid}/assistant/chat",
        headers=hdrs,
        json={"message": "How does VivahSthan work and what is my next step?"},
    )
    assert how.status_code == 200
    assert "Next recommended step" in how.json()["message"]["content"]

    # 2. How to upload Excel / QR invitation guidance
    excel = client.post(
        f"/api/weddings/{wid}/assistant/chat",
        headers=hdrs,
        json={"message": "How do I use the Excel upload option?"},
    )
    assert excel.status_code == 200
    assert "Name, Family name, Who" in excel.json()["message"]["content"]

    # 3. Live Reception confirmed count in Tamil (zero AI API call!)
    ta = client.post(
        f"/api/weddings/{wid}/assistant/chat",
        headers=hdrs,
        json={"message": "என்னோட reception-க்கு எத்தனை பேர் confirm பண்ணிருக்காங்க?"},
    )
    assert ta.status_code == 200
    assert ta.json()["message"]["toolTrace"] == ["get_event_guest_summary"]
    assert "உறுதி" in ta.json()["message"]["content"]

    # 4. Seating plan status & preview creation without AI
    plan = client.post(
        f"/api/weddings/{wid}/assistant/chat",
        headers=hdrs,
        json={"message": "What is the seating plan status?"},
    )
    assert plan.status_code == 200
    assert plan.json()["message"]["toolTrace"] == ["get_seating_summary"]

    # 5. Workspace-level sample wedding creation without AI
    ws = client.post(
        "/api/assistant/chat",
        headers=hdrs,
        json={"message": "Create a sample wedding"},
    )
    assert ws.status_code == 200
    assert ws.json()["message"]["pendingAction"]["kind"] == "create_sample_wedding"

    # 6. Multi-turn wedding creation ("add a wedding" -> reply with names & date)
    turn1 = client.post(
        "/api/assistant/chat",
        headers=hdrs,
        json={"message": "I want to add a wedding"},
    )
    assert turn1.status_code == 200
    assert turn1.json()["message"]["pendingAction"] is None

    turn2 = client.post(
        "/api/assistant/chat",
        headers=hdrs,
        json={"message": "Deepak & Ananya, Dec 27 2026"},
    )
    assert turn2.status_code == 200
    act = turn2.json()["message"]["pendingAction"]
    assert act["kind"] == "create_wedding"
    assert "Deepak & Ananya" in act["title"]
    assert act["payload"]["startDate"] == "2026-12-27"

    # 7. Walkthrough & specific feature explanation queries without AI
    walk = client.post(
        "/api/assistant/chat",
        headers=hdrs,
        json={"message": "Give me a walkthrough of this app"},
    )
    assert walk.status_code == 200
    assert "VivahSthan Walkthrough" in walk.json()["message"]["content"]

    time_q = client.post(
        f"/api/weddings/{wid}/assistant/chat",
        headers=hdrs,
        json={"message": "Explain why we ask for start time and end time"},
    )
    assert time_q.status_code == 200
    assert "overlapping" in time_q.json()["message"]["content"].lower()

    # 8. Screen-aware "How do I use this page?" explanation
    page_q = client.post(
        f"/api/weddings/{wid}/assistant/chat",
        headers=hdrs,
        json={"message": "How do I use this page?", "currentPath": f"/app/weddings/{wid}/events/e1/seating"},
    )
    assert page_q.status_code == 200
    assert "Seating Planner" in page_q.json()["message"]["content"]
