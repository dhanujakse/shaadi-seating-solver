"""The answers the chatbot gives by itself, without any AI service."""
from __future__ import annotations

import json
import re
import urllib.error
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.assistant import answers, llm, memory
from app.main import app
from app.models import Event, Guest

NOW = "2026-12-01T00:00:00+00:00"
GROUPS = ["Bride's side", "Groom's side", "Friends", "Colleagues", "VIP"]


def _event(n: int, name: str, kind: str) -> Event:
    return Event(eventId=f"w1~e{n}", weddingId="w1", name=name, eventType=kind, date="2027-01-20", startTime="18:00", endTime="22:00", expectedAttendance=100, createdAt=NOW, updatedAt=NOW)


def _guest(n: int, name: str, family: str) -> Guest:
    return Guest(guestId=f"w1~g{n}", weddingId="w1", name=name, familyGroupName=family, createdAt=NOW)


EVENTS = [_event(1, "Wedding Reception", "Reception"), _event(2, "Sangeet Night", "Sangeet")]
GUESTS = [_guest(1, "Meera Iyer", "Iyer"), _guest(2, "Arjun Iyer", "Iyer"), _guest(3, "Ravi Kumar", "Kumar")]


def key_of(text: str) -> str:
    return answers.choose(answers.read(text, EVENTS, GUESTS, GROUPS))


@pytest.mark.parametrize("text,key", [
    # counts
    ("How many members are total in the count?", "coming"), ("total count", "coming"), ("how many people are coming", "coming"), ("How many guests have confirmed for the reception?", "coming"),
    ("guest count for sangeet", "coming"), ("who all are coming?", "coming"), ("how many friends are coming?", "coming"), ("How many are from the bride's side?", "coming"), ("total gests", "coming"),
    ("how many from the Iyer family are coming", "coming"), ("How many kids?", "ages"), ("how many childrens and adults are there", "ages"), ("how many senior citizens", "ages"),
    ("how many plates of food do we need", "food"), ("food count", "food"), ("Who has not replied yet?", "waiting"), ("how many are not confirmed", "waiting"), ("who is not coming", "not_coming"),
    ("who can't come?", "not_coming"), ("Who has no seat yet?", "no_seat"), ("is anyone without a seat?", "no_seat"), ("how many tables are there", "chairs"), ("How many tables and chairs do we have?", "chairs"),
    ("how many people are seated", "chairs"), ("how many wheelchair users", "wheelchair"), ("how many cars", "parking"), ("is there enough parking?", "parking"), ("is anyone added twice", "twice"),
    ("when is the sangeet?", "events"), ("which events do we have", "events"), ("how many events", "events"), ("Where is the venue?", "events"), ("How many weddings do I have?", "weddings"),
    # people
    ("where is Meera sitting?", "person"), ("which table is Arjun Iyer at", "person"), ("is Ravi Kumar coming?", "person"), ("Meera Iyer", "person"),
    # how to
    ("how to add a guest", "add_guest"), ("add guest", "add_guest"), ("I want to add new person", "add_guest"), ("How do I delete a guest?", "delete_guest"), ("remove a guest", "delete_guest"),
    ("delete Meera Iyer", "delete_guest"), ("how can i remove the family", "delete_guest"), ("how to add tables", "add_table"), ("add tabel", "add_table"), ("how do I add a chair", "add_table"),
    ("add a table for the reception", "add_table"), ("how to remove a table", "delete_table"), ("how do i upload excel", "upload_list"), ("import csv file", "upload_list"), ("how to change guest name", "change_guest"),
    ("how to move a guest to another table", "move_guest"), ("remove a guest from the table", "move_guest"), ("add guests to a table", "move_guest"), ("how do I make the seating plan", "make_plan"), ("generate seating", "make_plan"),
    ("why is the button blinking", "rearrange"), ("how to rearrange the seats", "rearrange"), ("how to publish", "publish"), ("how do I print the plan", "print"), ("how to add an event", "add_event"),
    ("create a haldi", "add_event"), ("delete the sangeet", "delete_event"), ("change the reception date", "change_event"), ("add a venue", "add_venue"), ("how to invite guests", "invite"), ("where is the QR code", "invite"),
    ("how do I keep two guests apart", "keep_apart"), ("how to seat friends together", "sit_together"), ("add my own rule", "own_rule"), ("what are the rules", "rules"), ("seat grandma near the restroom", "wishes"),
    ("Keep elderly guests near the entrance and generate seating.", "wishes"), ("how do I mark the toilet", "restroom"), ("how to create a wedding", "add_wedding"), ("delete this wedding", "delete_wedding"),
    ("how does the couple log in", "couple_login"), ("I forgot my password", "sign_in"), ("undo my mistake", "undo"), ("how do I see it in 3d", "look_3d"), ("how to add vip", "add_guest"), ("how do I say they are VIP or friends", "who_are_they"), ("stop taking replies", "stop_replies"),
    # starting
    ("What should I do next?", "next"), ("I don't know what to do", "next"), ("how to start", "next"), ("help", "help"), ("hi", "hello"), ("thank you", "thanks"), ("and for the sangeet?", "same_again"),
    # not something we know
    ("how many vegetarians", "food_type"), ("what is the capital of France", ""), ("tell me a joke", ""),
    # other languages, in their own letters and in English letters
    ("என்னோட reception-க்கு எத்தனை பேர் confirm பண்ணிருக்காங்க?", "coming"), ("எத்தனை குழந்தைகள்?", "ages"), ("ethana per varanga", "coming"), ("guest eppadi add pannanum", "add_guest"),
    ("मेरी रिसेप्शन में कितने मेहमान कन्फर्म हैं?", "coming"), ("कितने बच्चे हैं", "ages"), ("kitne mehman aa rahe hain", "coming"), ("मेहमान कैसे जोड़ें", "add_guest"),
])
def test_it_understands(text, key):
    assert key_of(text) == key


def test_every_example_question_finds_its_own_answer():
    """The buttons under an answer must never lead to a wrong answer, or to none."""
    wrong = {ask: key_of(ask) for key, ask in answers.ASKS.items() if key_of(ask) != key}
    assert not wrong
    assert not {ask: left for ask in answers.ASKS.values() if (left := answers.read(ask, EVENTS, GUESTS, GROUPS).left)}


@pytest.mark.parametrize("text", ["how many hotel rooms are booked", "how many photographers are coming", "how many guests are from Chennai", "how many singers"])
def test_it_notices_words_it_does_not_know(text):
    assert answers.read(text, EVENTS, GUESTS, GROUPS).left


# ── Through the API ───────────────────────────────────────────────────────────
KEYS = ("OPENAI_API_KEY", "GROQ_API_KEY", "LLM_PROVIDER", "OLLAMA_BASE_URL")


class Person(TestClient):
    def ok(self, method, url, status=200, **kw):
        r = self.request(method, url, **kw)
        assert r.status_code == status, r.text
        return r.json()

    def ask(self, wid, text, **kw):
        return self.ok("POST", f"/api/weddings/{wid}/assistant/chat", json={"message": text, **kw})["message"]


@pytest.fixture()
def asha(monkeypatch):
    for k in KEYS:
        monkeypatch.delenv(k, raising=False)

    def never(*_):
        raise AssertionError("no AI service may be asked")

    monkeypatch.setattr(llm, "chat_completion", never)
    p = Person(app)
    p.name = f"a{uuid.uuid4().hex[:8]}@example.com"
    p.headers["Authorization"] = "Bearer " + p.ok("POST", "/api/auth/register", 201, json={"fullName": "Asha Planner", "email": p.name, "password": "Correct-horse-7"})["token"]
    return p


def small_wedding(p, source="ask"):
    wid = p.ok("POST", "/api/weddings", 201, json={"name": "Priya & Arun wedding", "coupleOrFamilyNames": "Priya & Arun", "startDate": "2027-01-19", "endDate": "2027-01-20", "organizerName": "Asha", "guestSource": source})["weddingId"]
    return wid


def with_guests(p):
    wid = small_wedding(p)
    eid = p.ok("POST", f"/api/weddings/{wid}/events", 201, json={"name": "Reception", "eventType": "Reception", "date": "2027-01-20", "startTime": "18:00", "endTime": "22:00", "expectedAttendance": 10})["eventId"]
    for name, more in (("Meera Iyer", {}), ("Little Anu", {"ageCategory": "child"}), ("Ravi Kumar", {"attendingStatus": "not_responded", "phone": "98400 12345"}), ("Old Friend", {"attendingStatus": "declined", "category": "Friends"}), ("Tara", {"category": "Friends"})):
        p.ok("POST", f"/api/weddings/{wid}/guests", 201, json={"name": name, **more})
    return wid, eid


def couple_of(p, wid):
    login = p.ok("POST", f"/api/weddings/{wid}/couple-login", json={"username": f"c-{uuid.uuid4().hex[:6]}"})
    c = Person(app)
    c.headers["Authorization"] = "Bearer " + c.ok("POST", "/api/auth/login", json={"username": login["username"], "password": login["passcode"]})["token"]
    return c


def test_counts_come_from_the_guest_list(asha):
    wid, eid = with_guests(asha)
    said = asha.ask(wid, "How many members are total in the count?")
    assert "5 people in total" in said["content"] and "3 people are coming (2 adults and 1 child)" in said["content"] and "1 person has not replied yet" in said["content"]
    assert "1 child coming" in asha.ask(wid, "how many kids")["content"]
    assert "food for 3 people, 2 adults and 1 child. If everyone who has not replied comes too: 4" in asha.ask(wid, "food count")["content"]
    assert "Ravi Kumar" in asha.ask(wid, "who has not replied")["content"]
    assert "Old Friend" in asha.ask(wid, "who is not coming")["content"]
    assert "Friends: 2 people on the list" in asha.ask(wid, "how many friends are coming")["content"]
    assert "no tables" in asha.ask(wid, "who has no seat")["content"]
    one = asha.ask(wid, "where is Meera sitting?")
    assert "coming, no seat yet" in one["content"] and "?guest=" in one["links"][0]["to"]
    assert "20 January 2027, 6:00 PM to 10:00 PM" in asha.ask(wid, "when is the reception")["content"]
    assert "could not find “Suresh”" in asha.ask(wid, "which table is Suresh at?")["content"]
    assert "no Haldi" in asha.ask(wid, "how many are coming to the haldi")["content"]


def test_a_count_is_never_given_for_a_question_it_did_not_understand(asha):
    wid, _ = with_guests(asha)
    said = asha.ask(wid, "how many guests are from Chennai")
    assert "not sure" in said["content"] and said["suggestions"][0] == "How many people are coming?" and "3 people" not in said["content"]


def test_it_leads_a_new_organizer_from_the_first_step_to_the_last(asha):
    for source, first_list in (("ask", "How do I invite guests?"), ("list", "How do I upload my guest list?")):
        wid = small_wedding(asha, source)
        hello = asha.ok("GET", f"/api/weddings/{wid}/assistant/history")["welcome"]
        assert hello["text"].startswith("Next: Add your events") and hello["links"][0]["to"].endswith("/events") and first_list in hello["suggestions"]
    asha.ok("POST", f"/api/weddings/{wid}/events", 201, json={"name": "Reception", "eventType": "Reception", "date": "2027-01-20", "startTime": "18:00", "endTime": "22:00", "expectedAttendance": 10})
    assert "Next: Add the venue" in asha.ask(wid, "what should I do next")["content"]
    assert "✓ Add your events" in asha.ask(wid, "what next")["content"]


def test_before_a_wedding_is_opened(asha):
    ask = lambda text: asha.ok("POST", "/api/assistant/chat", json={"message": text})["message"]  # noqa: E731
    assert "no weddings yet" in ask("How many weddings do I have?")["content"]
    assert ask("how do I add a wedding")["links"] == [{"label": "Add a wedding now", "to": "/app?add=1"}]
    wid = small_wedding(asha)
    assert "Priya & Arun wedding (19 January 2027)" in ask("what weddings do I have")["content"]
    assert ask("how to add a guest")["links"][0]["to"] == f"/app/weddings/{wid}"
    assert "Open one of your weddings" in ask("how many people are coming")["content"]


def test_the_couple_gets_counts_but_no_names_and_no_unfinished_plan(asha):
    wid, eid = with_guests(asha)
    couple = couple_of(asha, wid)
    assert "3 people are coming" in couple.ask(wid, "how many people are coming")["content"]
    for question in ("who has not replied", "who is not coming", "where is Meera sitting", "is anybody on the list twice", "who has no seat"):
        said = couple.ask(wid, question)
        assert not any(n in json.dumps(said) for n in ("Ravi", "Old Friend", "Meera Iyer", "/guests", "/seating")), said
    assert "organizer" in couple.ask(wid, "how do I delete a guest")["content"]
    assert "not published" in couple.ask(wid, "how many tables are there")["content"]


def test_the_free_helper_sees_only_the_question(asha, monkeypatch):
    wid, _ = with_guests(asha)
    sent = []

    def qwen(messages, tools):
        sent.append(messages)
        return llm.LlmResult(content='<think>They ask about {food}.</think>\n{"answer": "food", "event": "Reception"}')

    monkeypatch.setenv("GROQ_API_KEY", "gsk-test")
    monkeypatch.setattr(llm, "chat_completion", qwen)
    assert asha.ok("GET", "/api/assistant/status") == {"configured": True, "canPrepare": False, "voiceConfigured": False}
    assert "food for 3 people" in asha.ask(wid, "What quantity of biryani should Ravi Kumar order? Call 98400 12345")["content"]
    text = json.dumps(sent)
    assert "[guest]" in text and "[number]" in text and not any(secret in text for secret in ("Ravi", "Kumar", "Meera", "98400", "Priya"))
    # What we know ourselves never uses up the free questions
    asha.ask(wid, "how many people are coming")
    asha.ask(wid, "how do I add a guest")
    assert len(sent) == 1
    # It may only choose from our answers
    monkeypatch.setattr(llm, "chat_completion", lambda *_: llm.LlmResult(content='{"answer": "delete everything"}'))
    assert "not sure" in asha.ask(wid, "Sing something nice")["content"]


def test_it_keeps_working_when_the_ai_service_does_not(asha, monkeypatch):
    wid, _ = with_guests(asha)
    calls = []

    def down(*_):
        calls.append(1)
        raise llm.stop(502, "limit", "LLM_QUOTA")

    monkeypatch.setattr(llm, "chat_completion", down)
    monkeypatch.setattr(memory, "AI_QUESTIONS_A_DAY", 3)
    for name in ("GROQ_API_KEY", "OPENAI_API_KEY"):
        monkeypatch.setenv(name, "x-test")
    for _ in range(5):
        said = asha.ask(wid, "Sing something nice")
        assert "not sure" in said["content"] and said["suggestions"]
    assert len(calls) == 3, "nobody may use up the free questions of everybody else"
    monkeypatch.setenv("LLM_PROVIDER", "openai")
    assert "3 people are coming" in asha.ask(wid, "How many people are coming?")["content"]
    assert "3 பேர் வருகிறார்கள்" in asha.ask(wid, "எத்தனை பேர் வராங்க?")["content"]


def test_an_approved_change_happens_once(asha, monkeypatch):
    wid, _ = with_guests(asha)

    def model(messages, tools):
        if messages[-1]["role"] == "user":
            return llm.LlmResult(content="", tool_calls=[llm.ToolCall("1", "propose_add_guest", {"name": "Meera Iyer", "category": "friends"})])
        return llm.LlmResult(content="Ready.")

    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    monkeypatch.setattr(llm, "chat_completion", model)
    action = asha.ask(wid, "Add my friend Meera Iyer")["pendingAction"]
    url = f"/api/weddings/{wid}/assistant/actions/{action['actionId']}/confirm"
    asha.ok("POST", url, json={"approve": True})
    asha.ok("POST", url, 409, json={"approve": True})
    both = [g for g in asha.ok("GET", f"/api/weddings/{wid}/guests") if g["name"] == "Meera Iyer"]
    assert len(both) == 2 and {g["category"] for g in both} == {"Family", "Friends"}
    assert asha.ok("GET", f"/api/weddings/{wid}/overview")["duplicates"] == 0, "the organizer was warned, and said it is somebody else"


def test_a_change_that_is_not_valid_is_refused_and_can_be_tried_again(asha, monkeypatch):
    wid, _ = with_guests(asha)

    def model(messages, tools):
        if messages[-1]["role"] == "user":
            return llm.LlmResult(content="", tool_calls=[llm.ToolCall("1", "propose_update_guest_details", {"guest_name_or_id": "Tara", "family_name": "x" * 500})])
        return llm.LlmResult(content="Ready.")

    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    monkeypatch.setattr(llm, "chat_completion", model)
    action = asha.ask(wid, "Change the family of Tara")["pendingAction"]
    url = f"/api/weddings/{wid}/assistant/actions/{action['actionId']}/confirm"
    asha.ok("POST", url, 422, json={"approve": True})
    assert asha.ok("POST", url, json={"approve": False})["status"] == "cancelled"
    assert next(g for g in asha.ok("GET", f"/api/weddings/{wid}/guests") if g["name"] == "Tara")["familyGroupName"] is None


def test_conversations_go_when_the_wedding_goes(asha):
    wid, _ = with_guests(asha)
    asha.ask(wid, "who has not replied")
    assert memory.load_state(wid, asha.name)["messages"]
    asha.ok("DELETE", f"/api/weddings/{wid}")
    assert not memory.load_state(wid, asha.name)["messages"]


def test_phone_numbers_never_reach_a_model(asha, monkeypatch):
    wid, _ = with_guests(asha)
    seen = []

    def model(messages, tools):
        seen.append(json.dumps(messages))
        return llm.LlmResult(content="Here.") if messages[-1]["role"] == "tool" else llm.LlmResult(content="", tool_calls=[llm.ToolCall("1", "search_guests", {"query": "Ravi"})])

    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    monkeypatch.setattr(llm, "chat_completion", model)
    asha.ask(wid, "Tell me everything about the Ravi from Trichy")
    assert "Ravi Kumar" in seen[-1] and "98400" not in seen[-1]


def test_what_is_sent_to_each_service(monkeypatch):
    sent = []

    def post(url, body, headers, timeout=None):
        sent.append((url, body, headers))
        if "reasoning_effort" in body and len(sent) == 1:
            raise urllib.error.HTTPError(url, 400, "", {}, None)  # a model that does not know this setting
        return {"choices": [{"message": {"content": "hi"}}], "message": {"content": "hi"}}

    monkeypatch.setattr(llm, "_post_json", lambda url, body, headers, timeout=None: post(url, dict(body), headers, timeout))
    for k in KEYS:
        monkeypatch.delenv(k, raising=False)
    earlier = [{"role": "assistant", "content": "", "tool_calls": [{"id": "1", "type": "function", "function": {"name": "get_events", "arguments": '{"a": 1}'}}]}]
    monkeypatch.setenv("GROQ_API_KEY", "gsk-test")
    assert llm._default_chat([{"role": "user", "content": "x"}]).content == "hi"
    assert [u for u, _, _ in sent] == ["https://api.groq.com/openai/v1/chat/completions"] * 2 and "reasoning_effort" not in sent[1][1] and sent[0][2]["Authorization"] == "Bearer gsk-test"
    monkeypatch.setenv("LLM_PROVIDER", "ollama")
    llm._default_chat(earlier)
    assert sent[-1][0] == "http://127.0.0.1:11434/api/chat" and sent[-1][1]["messages"][0]["tool_calls"][0]["function"]["arguments"] == {"a": 1}


# ── The steps it gives ────────────────────────────────────────────────────────
WEBSITE = Path(__file__).parents[2] / "frontend" / "src"


def test_every_button_it_names_is_on_the_website():
    screens = "\n".join(p.read_text(encoding="utf-8") for p in WEBSITE.rglob("*.tsx")) + (WEBSITE / "lib.ts").read_text(encoding="utf-8")
    screens = screens.replace("&amp;", "&").replace("&apos;", "'")
    texts = [text for _, text, _, _ in answers.GUIDES.values()] + [text for _, text, _ in answers.PAGES] + [Path(answers.__file__).read_text(encoding="utf-8").split("# ── Answers ─")[1]]
    named = {n for text in texts for n in re.findall(r"“([^”{]+)”", text)}
    assert len(named) > 50
    assert not {n for n in named if n not in screens}


def test_every_link_leads_to_a_page():
    routes = (WEBSITE / "App.tsx").read_text(encoding="utf-8")
    for key, (_, _, place, label) in answers.GUIDES.items():
        assert bool(place) == bool(label), key
        assert place == "" or place[:3] in ("{g}", "{e}", "{s}", "{i}", "{p}", "{o}", "{w}", "{l}"), key
    for path in ("events", "invitation", "guests", "guests/about", "settings", "events/:eventId/seating", "events/:eventId/parking", "events/:eventId/plan"):
        assert f'path="{path}"' in routes, path
