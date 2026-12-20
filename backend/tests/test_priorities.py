"""Mandatory requirements, then high, medium and low preferences: scenarios A to M, through the real API on both databases."""
import sqlite3

import pytest

from app import repo as repo_module, workflow
from app.db import DynamoTable, LocalTable
from app.solver import engine
from test_api import family, new_wedding, plan, sign_up, storage, visitor  # noqa: F401  (storage runs every test on both databases)

repo = repo_module.repo


class Wedding:
    """One organizer with one event and a small room, so a test can say just what it is about."""

    def __init__(self):
        self.me = sign_up()
        self.wid, _, self.eid = new_wedding(self.me)

    def room(self, *tables, places=("entrance", "stage")):
        """tables: (chairs, wheelchair-friendly chairs). T1 is closest to the stage, the last one closest to the entrance."""
        objects = [{"objectId": f"o-{p}", "type": p, "label": p.title(), "x": 0 if p == "stage" else 400 * len(tables), "y": 300, "width": 60, "height": 60} for p in places]
        for i, (chairs, wheel) in enumerate(tables):
            objects.append({
                "objectId": f"T{i + 1}", "type": "round_table", "label": f"Table {i + 1}", "x": 100 + 400 * i, "y": 280, "width": 100, "height": 100, "capacity": chairs,
                "seats": [{"seatId": f"T{i + 1}-{n}", "label": f"{i + 1}.{n}", "relX": 10 * n, "relY": 0, "isAccessible": n < wheel} for n in range(chairs)],
            })
        return self.me.ok("PUT", f"/api/events/{self.eid}/layout", json={"objects": objects})

    def add(self, name, **kw):
        return self.me.ok("POST", f"/api/weddings/{self.wid}/guests", json={"name": name, **kw})["guestId"]

    def at_table(self, table, importance, n="c1"):
        return {"constraintId": n, "text": f"Wants to sit at {table}", "action": "sit_at_table", "targetId": table, "importance": importance}

    def rules(self, **kw):
        return self.me.ok("PUT", f"/api/events/{self.eid}/rules", json=kw)

    def plan(self, **kw):
        job = plan(self.me, self.eid, **kw)
        assert job["status"] == "SUCCEEDED", job
        return job["result"]

    def seats(self):
        return self.me.ok("GET", f"/api/events/{self.eid}/layout")["assignments"]

    def table_of(self, gid):
        return next((s.split("-")[0] for s, g in self.seats().items() if g == gid), None)

    def list(self):
        return self.me.ok("GET", f"/api/events/{self.eid}/constraints")

    def by_ref(self, only_active=True):
        return {c["ref"]: c for c in self.list()["constraints"] if c["active"] or not only_active}

    def change(self, constraint_id, status=200, **kw):
        return self.me.ok("PATCH", f"/api/events/{self.eid}/constraints/{constraint_id}", status, json=kw)

    def invite(self):
        return self.me.ok("GET", f"/api/weddings/{self.wid}/invitation")["token"]

    def personal_link(self, gid):
        return next(a["rsvpToken"] for a in self.me.ok("GET", f"/api/events/{self.eid}/attendance") if a["guestId"] == gid)


@pytest.fixture
def w():
    return Wedding()


# ── A to M ────────────────────────────────────────────────────────────────────
def test_a_without_any_wishes_everybody_gets_a_valid_chair(w):
    w.room((6, 0), (6, 0))
    for i in range(10):
        w.add(f"Guest {i}")
    r = w.plan()
    report = r["report"]
    assert r["status"] == "OPTIMAL" and report["provenBest"] and len(set(w.seats().values())) == 10
    assert (report["guestsConsidered"], report["guestsAssigned"], report["guestsNotAssigned"]) == (10, 10, 0)
    assert report["hardChecked"] == report["hardSatisfied"] == 2 and report["hardConflicts"] == []
    assert all(report[t] == {"satisfied": 0, "unsatisfied": 0, "missed": []} for t in ("high", "medium", "low"))


def test_b_one_high_wish_beats_any_number_of_low_ones(w):
    w.room((6, 0), (10, 0))
    low = [w.add(f"Low {i}", customConstraints=[w.at_table("T1", "low")]) for i in range(5)]
    star = w.add("Star", customConstraints=[w.at_table("T1", "high")], incompatibleGuestIds=low)  # either Star or the other five
    report = w.plan()["report"]
    assert w.table_of(star) == "T1" and {w.table_of(g) for g in low} == {"T2"}
    assert (report["high"]["satisfied"], report["low"]["satisfied"], report["low"]["unsatisfied"]) == (1, 0, 5)
    assert all(m["reason"] and m["guests"] for m in report["low"]["missed"])
    # The other way round: without the high wish, the five are served
    w.me.ok("PATCH", f"/api/guests/{star}", json={"customConstraints": []})
    again = w.plan()["report"]
    assert again["low"]["satisfied"] == 0, "six seated people are not moved for low wishes"
    assert again["provenBest"] and again["seatsHeld"] and "without moving" in again["summary"], "it must not claim that nothing better exists"
    fresh = w.plan(preserveExisting=False)["report"]
    assert fresh["low"] == {"satisfied": 5, "unsatisfied": 0, "missed": []} and w.table_of(star) == "T2"
    assert fresh["provenBest"] and not fresh["seatsHeld"] and "no better plan exists." in fresh["summary"]


def test_b2_medium_beats_low_and_nothing_low_is_lost_for_free(w):
    w.room((4, 0), (8, 0))
    low = [w.add(f"Low {i}", customConstraints=[w.at_table("T1", "low")]) for i in range(4)]
    mid = w.add("Mid", customConstraints=[w.at_table("T1", "medium")])
    report = w.plan()["report"]
    assert w.table_of(mid) == "T1" and report["medium"]["satisfied"] == 1
    assert report["low"]["satisfied"] == 3 and "full" in report["low"]["missed"][0]["reason"], "three still fit, and the fourth is told why not"
    assert [s["name"].split()[0] for s in w.plan()["report"]["stages"] if "priority" in s["name"]] == ["High", "Medium", "Low"]
    assert len(low) == 4


def test_c_wheelchairs_and_keeping_apart_hold_together(w):
    w.room((4, 1), (4, 0), (4, 1))
    a = w.add("Asha", requiresAccessibleSeat=True)
    b = w.add("Bala", requiresAccessibleSeat=True, incompatibleGuestIds=[a])
    for i in range(8):
        w.add(f"Guest {i}", customConstraints=[w.at_table("T1", "high")])
    r = w.plan()
    chairs = {g: s for s, g in w.seats().items()}
    assert {chairs[a], chairs[b]} == {"T1-0", "T3-0"}, "the only two wheelchair-friendly chairs, at different tables"
    assert r["report"]["hardChecked"] == r["report"]["hardSatisfied"] == 5


def test_d_what_is_impossible_is_explained_and_the_old_seats_stay(w):
    w.room((6, 2), (6, 0))
    a, b = w.add("Asha", requiresAccessibleSeat=True), w.add("Bala", requiresAccessibleSeat=True)
    w.add("Chitra")
    w.plan()
    old = w.seats()
    assert len(old) == 3
    w.me.ok("PATCH", f"/api/guests/{b}", json={"incompatibleGuestIds": [a]})
    r = w.plan()
    assert r["status"] == "INFEASIBLE"
    conflict = r["report"]["hardConflicts"][0]
    assert {"Asha", "Bala"} <= set(conflict["guests"]) and "must not share a table" in conflict["message"] and conflict["suggestion"]
    assert r["report"]["provenBest"] is False
    assert w.seats() == old, "the seats from before are kept"
    status = w.me.ok("GET", f"/api/events/{w.eid}/plan-status")
    assert status["needsCorrection"] and not status["canPublish"], "they stay, but they are marked"


def test_d2_mandatory_requirements_that_exclude_each_other_are_found_before_planning(w):
    w.room((4, 0), (4, 0))
    a = w.add("Asha", customConstraints=[w.at_table("T1", "must")])
    b = w.add("Bala", preferredCompanionIds=[a], importance={f"with:{a}": "must"}, customConstraints=[w.at_table("T2", "must")])
    found = w.me.ok("POST", f"/api/events/{w.eid}/constraints/validate")
    assert not found["ready"] and found["conflicts"][0]["code"] == "NO_TABLE_LEFT" and set(found["conflicts"][0]["guests"]) == {"Asha", "Bala"}
    r = w.plan()
    assert r["status"] == "INFEASIBLE" and w.seats() == {} and r["report"]["hardConflicts"]
    # Nothing was given up behind the organizer's back, and their own change solves it
    cid = w.by_ref()[f"guest:{b}:custom:c1"]["constraintId"]
    assert w.change(cid, importance="low")["priority"] == "LOW"
    assert w.plan()["status"] == "OPTIMAL" and w.table_of(a) == w.table_of(b) == "T1"


def test_e_a_family_of_four_from_the_qr_code_sits_together(w):
    w.room((5, 0), (5, 0), (5, 0))
    for i in range(6):
        w.add(f"Guest {i}")
    visitor().ok("POST", f"/api/invite/{w.invite()}/rsvp", json=family("Meera Iyer", "Arjun", "Diya", "Kavin", events=[w.eid], preferences={"importance": {"family": "high"}}))
    fam = next(c for c in w.by_ref().values() if c["category"] == "family")
    assert (fam["source"], fam["type"], fam["priority"], len(fam["guestIds"])) == ("qr", "SOFT", "HIGH", 4)
    w.plan()
    assert len({w.table_of(g) for g in fam["guestIds"]}) == 1


def test_e2_a_family_that_must_sit_together_but_is_too_large_is_reported(w):
    w.room((4, 0), (4, 0))
    visitor().ok("POST", f"/api/invite/{w.invite()}/rsvp", json=family(*[f"Iyer {i}" for i in range(6)], events=[w.eid], preferences={"importance": {"family": "must"}}))
    r = w.plan()
    conflict = r["report"]["hardConflicts"][0]
    assert r["status"] == "INFEASIBLE" and conflict["code"] == "GROUP_TOO_LARGE" and "larger table" in conflict["suggestion"]
    fam = next(c for c in w.by_ref().values() if c["category"] == "family")
    assert not fam["verified"], "a “must” from a guest is for the organizer to look at"
    assert w.change(fam["constraintId"], importance="high")["type"] == "SOFT"
    r = w.plan()
    assert r["status"] in ("OPTIMAL", "FEASIBLE") and "largest table has 4 chairs" in r["report"]["high"]["missed"][0]["reason"]


def test_f_the_same_surname_alone_never_makes_a_family(w):
    w.room((2, 0), (2, 0), (2, 0))
    for n in ("Meera", "Arjun", "Diya"):
        w.add(n, familyGroupName="Iyer")
    assert not [c for c in w.by_ref().values() if c["category"] == "family"]
    w.me.ok("POST", f"/api/weddings/{w.wid}/guests/bulk", json={"guests": [{"name": n, "familyGroupName": "Nair"} for n in ("Ravi", "Latha")]})
    assert not [c for c in w.by_ref().values() if c["category"] == "family"], "not for a list either"
    w.me.ok("POST", f"/api/weddings/{w.wid}/guests/bulk", json={"guests": [{"name": n, "familyGroupName": "Menon"} for n in ("Anu", "Vinod")], "keepFamilies": True})
    together = [c for c in w.by_ref().values() if c["category"] == "family"]
    assert len(together) == 1 and "Menon" in together[0]["description"], "unless the organizer says so"


def test_g_what_is_written_down_for_one_guest_is_kept_and_followed(w):
    w.room((4, 0), (4, 0))
    g = w.add("Asha", customConstraints=[w.at_table("T2", "high"), {"constraintId": "c2", "text": "Needs a cushion"}])
    w.add("Bala")
    refs = w.by_ref()
    mine, words = refs[f"guest:{g}:custom:c1"], refs[f"guest:{g}:custom:c2"]
    assert (mine["source"], mine["category"], mine["tableId"], mine["priority"], mine["applied"]) == ("organizer", "at_table", "T2", "HIGH", True)
    assert not words["applied"] and not words["verified"], "only words: shown to the organizer, never pretended to be followed"
    # Changing something else about the guest loses nothing
    w.me.ok("PATCH", f"/api/guests/{g}", json={"phone": "+91 98000 00000", "category": "Friends"})
    assert w.by_ref()[mine["ref"]] == mine
    report = w.plan()["report"]
    assert w.table_of(g) == "T2" and report["high"]["satisfied"] == 1 and any("cushion" in t for t in report["needsReview"])


def test_h_wishes_from_a_reply_are_in_the_list_with_their_source(w):
    w.room((4, 0), (4, 0), (4, 0))
    g = w.add("Asha", attendingStatus="expected", comfortPreferences={"preferNearEntrance": True})
    link = w.personal_link(g)
    page = visitor().ok("GET", f"/api/rsvp/{link}")
    assert page["wishes"] == {"importance": {}}, "what the organizer noted is not shown on a public page"
    answer = {"attendingStatus": "confirmed", "seatingNotes": "Close to my friends", "wishes": {"nearStage": True, "nearEntrance": False, "importance": {"nearStage": "high"}}}
    for _ in range(2):  # sending it twice does not make two of it
        visitor().ok("POST", f"/api/rsvp/{link}", json=answer)
    refs = w.by_ref()
    stage = refs[f"guest:{g}:nearStage"]
    assert (stage["source"], stage["priority"], stage["priorityChosen"], stage["verified"]) == ("reply", "HIGH", True, True)
    assert refs[f"guest:{g}:nearEntrance"]["source"] == "organizer", "a guest cannot take back what the organizer wrote down"
    assert not refs[f"guest:{g}:nearEntrance"]["priorityChosen"] and refs[f"guest:{g}:nearEntrance"]["priority"] == "MEDIUM", "nobody said, so it is the default, and marked"
    assert not refs[f"guest:{g}:note"]["applied"] and "Close to my friends" in refs[f"guest:{g}:note"]["description"]
    assert visitor().ok("GET", f"/api/rsvp/{link}")["wishes"] == {"nearStage": True, "importance": {"nearStage": "high"}}
    w.plan()
    assert w.table_of(g) == "T1"
    visitor().ok("POST", f"/api/rsvp/{link}", json={**answer, "wishes": {"nearStage": False}})
    assert f"guest:{g}:nearStage" not in w.by_ref() and w.by_ref(only_active=False)[f"guest:{g}:nearStage"]["active"] is False
    visitor().ok("POST", f"/api/rsvp/{link}", 422, json={**answer, "wishes": {"importance": {"nearStage": "urgent"}}})


def test_h2_a_family_reply_keeps_its_wishes_when_it_is_changed(w):
    w.room((6, 0), (6, 0))
    form = family("Meera Iyer", "Arjun", events=[w.eid], preferences={"nearStage": True, "warmZone": True, "importance": {"nearStage": "low", "warm": "must"}}, separationRequest="Uncle Ravi")
    link = visitor().ok("POST", f"/api/invite/{w.invite()}/rsvp", json=form)["editToken"]
    first = w.by_ref()
    mine = [c for r, c in first.items() if r.endswith((":nearStage", ":warm"))]
    assert {(c["source"], c["category"], c["type"], c["verified"]) for c in mine} == {("qr", "near", "SOFT", True), ("qr", "warm", "HARD", False)} and len(mine) == 4
    assert any(c["category"] == "note" and "Uncle Ravi" in c["description"] for c in first.values())
    reply = visitor().ok("GET", f"/api/reply/{link}")["reply"]
    assert reply["preferences"]["importance"] == {"nearStage": "low", "warm": "must"}
    reply["attendees"].append({"name": "Diya", "ageCategory": "child"})
    visitor().ok("PUT", f"/api/reply/{link}", json=reply)
    second = w.by_ref()
    assert all(second[r]["constraintId"] == c["constraintId"] and second[r]["createdAt"] == c["createdAt"] for r, c in first.items()), "the same entries, not new ones"
    assert len([r for r in second if r.endswith(":nearStage")]) == 3
    reply = visitor().ok("GET", f"/api/reply/{link}")["reply"]
    reply["attending"], reply["eventIds"] = False, []
    visitor().ok("PUT", f"/api/reply/{link}", json=reply)
    assert not [c for c in w.by_ref().values() if c["guestIds"]], "who is not coming needs nothing"


def test_i_general_rules_only_touch_the_guests_they_are_about(w):
    w.room((4, 1), (4, 1), (4, 1), places=("entrance",))
    vip, old, wheel, other = w.add("Vip", category="VIP"), w.add("Old", ageCategory="elderly"), w.add("Wheel", requiresAccessibleSeat=True), w.add("Other")
    refs = w.by_ref()
    assert refs["general:vip"]["guestIds"] == [vip] and refs["general:elderly-walk"]["guestIds"] == [old] and refs["general:wheelchair-entrance"]["guestIds"] == [wheel]
    assert not any(other in c["guestIds"] for c in refs.values())
    review = w.list()["review"]
    assert any("The stage is not marked" in t for t in review["incomplete"]), "there is no stage in this room, and none is made up"
    report = w.plan()["report"]
    assert any("The stage is not marked" in t for t in report["incomplete"])
    assert w.table_of(wheel) == "T3"
    w.rules(priorities={"prioritiseVip": False})
    assert "general:vip" not in w.by_ref() and w.by_ref(only_active=False)["general:vip"]["active"] is False


def test_j_a_high_wish_of_a_guest_comes_before_a_medium_rule_of_the_organizer(w):
    w.room((2, 0), (6, 0))
    vips = [w.add(f"Vip {i}", category="VIP") for i in range(2)]
    guest = w.add("Asha", customConstraints=[w.at_table("T1", "high")])
    rule = {"ruleId": "r1", "name": "VIP table", "description": "Table 1 is for VIP guests", "targetType": "vip", "action": "reserve_table", "actionTargetId": "T1", "priority": "normal"}
    w.rules(customRules=[rule])
    report = w.plan()["report"]
    assert w.table_of(guest) == "T1" and report["high"]["unsatisfied"] == 0
    missed = next(m for m in report["medium"]["missed"] if m["source"] == "organizer_rule")
    assert "VIP table" in missed["description"] and missed["guests"] == ["Asha"] and "higher priority" in missed["reason"]
    # Mandatory is another matter: then the rule wins and the guest is told why
    w.rules(customRules=[{**rule, "priority": "must"}])
    report = w.plan()["report"]
    assert w.table_of(guest) == "T2" and "mandatory" in report["high"]["missed"][0]["reason"] and len(vips) == 2


def test_k_everything_is_still_there_after_a_restart(w, monkeypatch, tmp_path):
    w.room((4, 0), (4, 0))
    w.add("Asha", comfortPreferences={"preferNearStage": True}, importance={"nearStage": "high"})
    w.rules(rules=[{"ruleId": "r1", "kind": "near", "who": {"kind": "group", "value": "Family"}, "place": "entrance", "importance": "low"}])
    w.plan()
    before, report = w.list(), w.me.ok("GET", f"/api/events/{w.eid}/optimization/latest")["report"]
    saved = repo.list_constraints(w.eid)
    assert {c.constraintId for c in saved} == {c["constraintId"] for c in before["constraints"]}, "they are rows in the database, not only worked out"
    again = LocalTable(tmp_path / "t.db") if repo.table.name == "local" else DynamoTable("t")
    monkeypatch.setattr(repo, "table", again)
    assert w.list() == before and w.me.ok("GET", f"/api/events/{w.eid}/optimization/latest")["report"] == report


@pytest.mark.parametrize("fault", ["crash", "time", "save"])
def test_l_a_plan_that_fails_changes_nothing(w, fault, monkeypatch):
    w.room((4, 0), (4, 0))
    first = w.add("Asha")
    w.plan()
    room, event = w.me.ok("GET", f"/api/events/{w.eid}/layout"), repo.get_event(w.eid)
    w.add("Bala", incompatibleGuestIds=[first])
    if fault == "crash":
        monkeypatch.setattr(workflow, "make_plan", lambda *a: 1 / 0)
    elif fault == "time":
        from app.solver import model

        monkeypatch.setattr(model, "improve", lambda *a: model.Outcome("UNKNOWN", {}, []))
    else:
        real = repo.table.write

        def write(writes):
            writes = list(writes)
            if any(x.row.sk == "RESULT" for x in writes) and len(writes) > 1:
                raise sqlite3.OperationalError("the disk is full")
            real(writes)

        monkeypatch.setattr(repo.table, "write", write)
    job = plan(w.me, w.eid)
    if fault == "time":
        assert job["result"]["status"] == "UNKNOWN" and not job["result"]["report"]["provenBest"]
    else:
        assert job["status"] == "FAILED" and "try again" in job["error"]
    assert w.me.ok("GET", f"/api/events/{w.eid}/layout") == room and repo.get_event(w.eid) == event


def test_m_planning_again_moves_nobody_and_doubles_nothing(w):
    w.room((6, 1), (6, 0), (6, 0))
    ids = [w.add(f"Guest {i}", comfortPreferences={"preferNearStage": i % 2 == 0}, importance={"nearStage": "low"} if i % 4 == 0 else {}) for i in range(14)]
    w.me.ok("PATCH", f"/api/guests/{ids[0]}", json={"incompatibleGuestIds": [ids[2]]})
    w.plan()
    seats, entries = w.seats(), w.list()
    for _ in range(3):
        r = w.plan()
        assert w.seats() == seats and r["guestsMovedCount"] == 0 and r["report"]["moves"] == []
    assert w.list() == entries


# ── Proposals ─────────────────────────────────────────────────────────────────
def test_a_proposal_changes_nothing_until_the_organizer_says_yes(w):
    w.room((4, 0), (4, 0))
    a = w.add("Asha")
    w.plan()
    old, was = w.seats(), w.table_of(a)
    goal = "T2" if was == "T1" else "T1"
    w.me.ok("PATCH", f"/api/guests/{a}", json={"customConstraints": [w.at_table(goal, "high")]})
    r = w.plan(previewOnly=True)
    assert r["preview"] and w.seats() == old
    move = r["report"]["moves"][0]
    assert move["name"] == "Asha" and "high-priority preference" in move["reason"]
    waiting = w.me.ok("GET", f"/api/events/{w.eid}/proposal")
    assert waiting["resultId"] == r["resultId"]
    use = lambda status, rid=r["resultId"]: w.me.ok("POST", f"/api/events/{w.eid}/proposal/apply", status, json={"resultId": rid})  # noqa: E731
    use(409, f"{w.eid}-j0123456789")
    room = use(200)
    assert w.table_of(a) == goal and use(200) == room, "a second tap changes nothing"
    assert w.me.ok("GET", f"/api/events/{w.eid}/proposal") is None
    assert w.me.ok("GET", f"/api/events/{w.eid}/plan-status")["changes"] == []
    versions = w.me.ok("GET", f"/api/events/{w.eid}/layout/versions")
    back = next(v for v in versions if v["versionNumber"] < room["version"] and v["seated"])
    w.me.ok("POST", f"/api/events/{w.eid}/layout/versions/{back['versionId']}/restore")
    assert w.seats() == old, "and the seats from before can be brought back"


def test_a_proposal_that_is_out_of_date_is_refused(w):
    room = w.room((4, 0), (4, 0))
    a, b = w.add("Asha"), w.add("Bala")
    apply = lambda r: w.me.ok("POST", f"/api/events/{w.eid}/proposal/apply", 409, json={"resultId": r["resultId"]})  # noqa: E731
    r = w.plan(previewOnly=True)
    w.me.ok("PUT", f"/api/events/{w.eid}/layout", json={"objects": room["objects"]})
    assert "room was changed" in apply(r)["detail"]
    r = w.plan(previewOnly=True)
    w.me.ok("PUT", f"/api/events/{w.eid}/attendance", json={"updates": [{"guestId": a, "attendingStatus": "declined"}]})
    assert "guest list or the rules changed" in apply(r)["detail"]
    r = w.plan(previewOnly=True)
    w.me.ok("DELETE", f"/api/events/{w.eid}/proposal")
    assert w.me.ok("GET", f"/api/events/{w.eid}/proposal") is None
    apply(r)
    assert w.seats() == {} and b


# ── The list ──────────────────────────────────────────────────────────────────
def test_changing_an_entry_changes_the_record_it_came_from(w):
    w.room((4, 0), (4, 0))
    a = w.add("Asha", comfortPreferences={"preferNearStage": True})
    b = w.add("Bala", incompatibleGuestIds=[a])
    w.rules(rules=[{"ruleId": "r1", "kind": "near", "who": {"kind": "group", "value": "Family"}, "place": "stage"}])
    refs = w.by_ref()
    cid = lambda ref: refs[ref]["constraintId"]  # noqa: E731
    pair = f"pair:{min(a, b)}~{max(a, b)}:apart"
    guest = lambda gid: next(g for g in w.me.ok("GET", f"/api/weddings/{w.wid}/guests") if g["guestId"] == gid)  # noqa: E731
    assert w.change(cid(f"guest:{a}:nearStage"), importance="high")["priority"] == "HIGH" and guest(a)["importance"] == {"nearStage": "high"}
    assert refs[pair]["type"] == "HARD" and w.change(cid(pair), importance="low")["type"] == "SOFT" and guest(b)["importance"] == {f"apart:{a}": "low"}
    assert w.change(cid("rule:r1"), importance="must")["type"] == "HARD" and w.me.ok("GET", f"/api/weddings/{w.wid}/events")[0]["rules"][0]["importance"] == "must"
    assert w.change(cid("rule:r1"), active=False)["active"] is False and w.change(cid("rule:r1"), active=True)["active"]
    assert w.change(cid(pair), active=False)["active"] is False and guest(b)["incompatibleGuestIds"] == [a], "switched off, but not forgotten"
    assert w.change(cid(pair), active=True)["active"]
    w.change(cid("venue:capacity"), 409, importance="low")
    w.change(cid("venue:capacity"), 409, active=False)
    w.change(f"{w.eid}-c0123456789", 404, active=False)
    # Removing the guest removes what is about them, and only that
    w.me.ok("DELETE", f"/api/guests/{a}")
    left = {c["ref"] for c in w.list()["constraints"]}
    assert not any(a in ref for ref in left) and "rule:r1" in left


def test_a_must_from_a_guest_waits_for_the_organizer_until_it_changes_again(w):
    w.room((4, 0), (4, 0))
    g = w.add("Asha", attendingStatus="expected")
    link, ref = w.personal_link(g), f"guest:{g}:nearStage"
    say = lambda level: visitor().ok("POST", f"/api/rsvp/{link}", json={"attendingStatus": "confirmed", "wishes": {"nearStage": True, "importance": {"nearStage": level}}})  # noqa: E731
    say("must")
    entry = w.by_ref()[ref]
    assert entry["type"] == "HARD" and not entry["verified"] and entry["description"] in w.list()["review"]["needsReview"]
    assert w.change(entry["constraintId"], verified=True)["verified"]
    say("must")
    assert w.by_ref()[ref]["verified"], "the same answer again does not ask again"
    say("high")
    say("must")
    assert w.by_ref()[ref]["verified"], "exactly what was confirmed"
    w.change(entry["constraintId"], verified=False)
    assert not w.by_ref()[ref]["verified"]


def test_the_tie_between_equal_wishes_is_for_the_organizer_to_decide(w):
    w.room((1, 0), (6, 0))
    guest, group = w.add("Asha", customConstraints=[w.at_table("T1", "high")]), w.add("Bala", category="Friends")
    rule = {"ruleId": "r1", "name": "Friends first", "description": "Friends sit at Table 1", "targetType": "group", "targetValue": "Friends", "action": "sit_at_table", "actionTargetId": "T1", "priority": "high"}
    for side, winner in (("guests", guest), ("organizer", group), ("guests", guest)):
        w.rules(customRules=[rule], priorities={"tieBreak": side})
        report = w.plan()["report"]
        assert w.table_of(winner) == "T1" and report["tieBreak"] == side and (report["high"]["satisfied"], report["high"]["unsatisfied"]) == (1, 1)


def test_nobody_else_can_read_or_change_the_list(w):
    w.room((4, 0))
    w.add("Asha", comfortPreferences={"preferNearStage": True})
    stranger, (_, _, theirs) = sign_up("other"), (None, None, None)
    cid = w.list()["constraints"][0]["constraintId"]
    for method, path in (("GET", "constraints"), ("POST", "constraints/validate"), ("PATCH", f"constraints/{cid}"), ("GET", "proposal"), ("POST", "proposal/apply"), ("DELETE", "proposal")):
        assert stranger.request(method, f"/api/events/{w.eid}/{path}", json={}).status_code == 404
    _, _, theirs = new_wedding(stranger)
    stranger.ok("PATCH", f"/api/events/{theirs}/constraints/{cid}", 404, json={"active": False})


def test_the_solver_never_claims_more_than_it_proved(w, monkeypatch):
    """With next to no time the plan is valid, but it must not be called the best one."""
    w.room(*[(8, 1)] * 12)
    for i in range(24):
        visitor().ok("POST", f"/api/invite/{w.invite()}/rsvp", json=family(*[f"P{i}-{k}" for k in range(1 + i % 4)], events=[w.eid], preferences={"nearStage": i % 2 == 0, "quiet": i % 3 == 0}))
    from app.solver import model

    real = model.improve
    monkeypatch.setattr(model, "improve", lambda p, start, seconds: real(p, start, 0.0))
    r = engine.make_plan(repo.get_event(w.eid), repo.get_layout(w.eid), repo.list_guests(w.wid), workflow.OptimizationRequest(priorities=repo.get_event(w.eid).priorities), "x")
    assert r.status == "FEASIBLE" and not r.report.provenBest and "better one may exist" in r.report.summary and r.assignedCount == r.totalGuests
