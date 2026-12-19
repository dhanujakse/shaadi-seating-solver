"""Changes the chatbot prepares from one sentence, help for the page somebody is on, and answers in Tamil and Hindi."""
from __future__ import annotations

from datetime import date

import pytest
from test_answers import WEBSITE, asha, couple_of, small_wedding, with_guests  # noqa: F401 - asha is a fixture

from app.assistant import answers, orders


def workspace(p, text, **kw):
    return p.ok("POST", "/api/assistant/chat", json={"message": text, **kw})["message"]


def approve(p, wid, said):
    at = f"/api/weddings/{wid}/assistant" if wid else "/api/assistant"
    return p.ok("POST", f"{at}/actions/{said['pendingAction']['actionId']}/confirm", json={"approve": True})


def names(p, wid):
    return {g["name"] for g in p.ok("GET", f"/api/weddings/{wid}/guests")}


@pytest.mark.parametrize("text,day,rest", [
    ("Arjun & Meera, 2026-12-27", "2026-12-27", "Arjun & Meera"), ("Arjun & Meera starting on 27/12/2026", "2026-12-27", "Arjun & Meera"), ("Haldi on 1st of Feb 2027", "2027-02-01", "Haldi"),
    ("Deepak & Ananya, Dec 27 2026", "2026-12-27", "Deepak & Ananya"), ("Haldi on 31 February 2027", None, "Haldi on 31 February 2027"),
])
def test_dates(text, day, rest):
    found, left = orders._day(text)
    assert (found and found.isoformat(), left) == (day, rest)


def test_a_date_without_a_year_is_the_one_closest_to_the_wedding():
    assert orders._day("Haldi 30 Dec", date(2027, 1, 19))[0] == date(2026, 12, 30)
    assert orders._day("Haldi 2 Jan", date(2026, 12, 27))[0] == date(2027, 1, 2)


@pytest.mark.parametrize("text,name,family", [
    ("add guest Suresh Babu", "Suresh Babu", None), ("Please add a new guest named Suresh Babu.", "Suresh Babu", None), ("add Suresh Babu to the guest list", "Suresh Babu", None),
    ("I want to add guest Suresh from the Iyer family", "Suresh", "Iyer"), ("add Suresh to the Iyer family", "Suresh", "Iyer"),
])
def test_a_guest_is_added_only_after_a_yes(asha, text, name, family):
    wid, _ = with_guests(asha)
    said = asha.ask(wid, text)
    assert name not in names(asha, wid) and "Nothing is saved until then" in said["content"]
    approve(asha, wid, said)
    guest = next(g for g in asha.ok("GET", f"/api/weddings/{wid}/guests") if g["name"] == name)
    assert guest["familyGroupName"] == family


@pytest.mark.parametrize("text", [
    "how do I add a guest", "add guest", "add a guest", "add guest list", "add guest Raj and Priya", "add guest for the reception", "don't delete Meera Iyer", "how do I delete Meera Iyer", "remove Meera from the table",
    "delete Meera Iyer from the reception", "delete the Iyer family", "delete Suresh", "delete guest", "add an event", "add an event called Haldi", "add an event at Lotus Hall on 3 feb", "add a table", "make a table on 3 feb",
    "how many people are coming", "How do I make the seating plan?",
])
def test_nothing_is_prepared_when_it_is_not_clear(asha, text):
    wid, _ = with_guests(asha)
    assert asha.ask(wid, text)["pendingAction"] is None


def test_removing_a_guest(asha):
    wid, _ = with_guests(asha)
    said = asha.ask(wid, "delete Meera Iyer")
    assert said["pendingAction"]["risk"] == "high" and "Meera Iyer" in names(asha, wid)
    approve(asha, wid, said)
    assert "Meera Iyer" not in names(asha, wid)


def test_adding_an_event(asha):
    wid, _ = with_guests(asha)
    said = asha.ask(wid, "add a haldi on 18 January from 10 am to 1:30 pm")
    assert said["pendingAction"]["summary"] == "18 January 2027, 10:00 AM to 1:30 PM."
    approve(asha, wid, said)
    haldi = next(e for e in asha.ok("GET", f"/api/weddings/{wid}/events") if e["name"] == "Haldi")
    assert (haldi["date"], haldi["startTime"], haldi["endTime"]) == ("2027-01-18", "10:00", "13:30")
    assert "already have" in asha.ask(wid, "Create event Haldi on 2027-01-18")["content"]


def test_the_seating_plan_from_the_chat(asha):
    wid = asha.ok("POST", "/api/weddings/sample", 201)["weddingId"]
    which = asha.ask(wid, "make the seating plan")
    assert which["content"] == "For which event?" and which["pendingAction"] is None and len(which["suggestions"]) == 2
    assert asha.ask(wid, which["suggestions"][0])["pendingAction"]["kind"] == "seating_plan"
    bare, _ = with_guests(asha)
    said = asha.ask(bare, "make the seating plan")  # there is no table yet
    assert said["pendingAction"] is None and "cannot be made yet" in said["content"] and said["links"]


def test_a_wedding_from_its_names_and_date(asha):
    said = workspace(asha, "Create a wedding for Arjun and Meera")
    assert said["pendingAction"] is None and "Arjun & Meera, 27 December" in said["content"]
    said = workspace(asha, "Arjun & Meera, Dec 27 2026")
    wid = approve(asha, "", said)["createdWeddingId"]
    made = asha.ok("GET", f"/api/weddings/{wid}")
    made = made.get("wedding", made)
    assert (made["coupleOrFamilyNames"], made["startDate"]) == ("Arjun & Meera", "2026-12-27")
    assert workspace(asha, "create a sample wedding")["pendingAction"]["kind"] == "create_sample_wedding"
    for text in ("how do I add a wedding", "add a wedding", "Can I try a sample wedding?", "hello and thanks"):
        assert workspace(asha, text)["pendingAction"] is None, text


def test_the_couple_cannot_prepare_a_change(asha):
    wid, _ = with_guests(asha)
    couple = couple_of(asha, wid)
    for text in ("add guest Suresh Babu", "delete Meera Iyer", "create event Haldi on 2027-01-18", "make the seating plan"):
        assert couple.ask(wid, text)["pendingAction"] is None, text
    assert workspace(couple, "Arjun & Meera, 27 December 2026")["pendingAction"] is None


# ── Help for this page ────────────────────────────────────────────────────────
def test_it_explains_the_page_somebody_is_on(asha):
    wid, eid = with_guests(asha)
    at = f"/app/weddings/{wid}"
    for page, says in (("/guests", "guest list"), ("/guests/about", "who each family is"), ("/events", "This is Events"), (f"/events/{eid}/seating", "This is Seating"), (f"/events/{eid}/parking/", "This is Parking"), (f"/events/{eid}/plan", "finished plan"), ("/invitation", "This is Invitation"), ("/settings", "This is Settings"), ("", "Next: ")):
        for text in ("How do I use this page?", "what do I do here", "explain this screen", "Give me a walkthrough of this wedding"):
            assert says in asha.ask(wid, text, currentPath=at + page)["content"], (page, text)
    assert "all your weddings" in workspace(asha, "How do I use this page?", currentPath="/app")["content"]
    couple = couple_of(asha, wid)
    assert "Share the invitation" in couple.ask(wid, "How do I use this page?", currentPath=at)["content"]
    routes = (WEBSITE / "App.tsx").read_text(encoding="utf-8")
    assert all(f'{path.split("/")[-1]}"' in routes for path, _, _ in answers.PAGES)


# ── Tamil and Hindi ───────────────────────────────────────────────────────────
@pytest.mark.parametrize("text,language,says", [
    ("எத்தனை பேர் வராங்க?", "ta", "3 பேர் வருகிறார்கள் (பெரியவர்கள் 2, குழந்தைகள் 1). 1 பேர் இன்னும் பதில் சொல்லவில்லை."), ("ethana per varanga", "ta", "3 பேர் வருகிறார்கள்"), ("எத்தனை குழந்தைகள்?", "ta", "குழந்தைகள் 1"),
    ("कितने मेहमान आ रहे", "hi", "3 लोग आ रहे हैं (बड़े 2, बच्चे 1)।"), ("kitne mehman aa rahe hain", "hi", "3 लोग आ रहे हैं"), ("कितने बच्चे हैं", "hi", "बच्चे 1"), ("कितने मेहमान के लिए खाना", "hi", "3 लोगों के लिए खाना"),
    ("how many people are coming", "en", "3 people are coming"), ("guest eppadi add pannanum", "en", "1. Open Guests"),
])
def test_numbers_come_back_in_the_language_of_the_question(asha, text, language, says):
    wid, _ = with_guests(asha)
    said = asha.ask(wid, text)
    assert says in said["content"] and said["language"] == language


def test_every_number_has_words_in_both_languages(asha):
    wid = asha.ok("POST", "/api/weddings/sample", 201)["weddingId"]
    from app.repo import repo
    w = answers.Wed(repo.get_wedding(wid), repo.get_user(asha.name), None)
    q = answers.read("", w.events, w.guests)
    for key in answers.IN_WORDS:
        for language in ("ta", "hi"):
            assert len(answers.in_their_language(key, w, q, language).splitlines()) >= 2, key


def test_all_ai_services_can_be_switched_off(asha, monkeypatch):
    wid = small_wedding(asha)
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    monkeypatch.setenv("LLM_PROVIDER", "builtin")  # the test would fail if a service were asked
    assert asha.ok("GET", "/api/assistant/status") == {"configured": False, "canPrepare": False, "voiceConfigured": False}
    assert "not sure" in asha.ask(wid, "Sing something nice")["content"]
