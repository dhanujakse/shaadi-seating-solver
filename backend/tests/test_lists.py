"""Guest lists from a file, people listed twice, what the organizer says about guests, and their own seating rules."""
import io
import zipfile

import pytest
from openpyxl import Workbook, load_workbook

from app import same
from app.models import Guest
from test_api import family, new_wedding, plan, sign_up, storage, visitor  # noqa: F401  (storage runs every test on both databases)

HEAD = ["Name", "Family name", "Who"]


def excel(*rows, head=HEAD, title="Guests"):
    book = Workbook()
    book.active.title = title
    for row in [head, *rows]:
        book.active.append(row)
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


def check(p, wid, raw, status=200):
    return p.ok("POST", f"/api/weddings/{wid}/guests/check-file", status, content=raw, headers={"Content-Type": "application/octet-stream"})


def add(p, wid, rows, **kw):
    keep = ("name", "familyGroupName", "ageCategory", "allowDuplicate")
    return p.ok("POST", f"/api/weddings/{wid}/guests/bulk", json={"guests": [{k: r[k] for k in keep if k in r} for r in rows], **kw})


def names(p, wid):
    return {g["name"]: g for g in p.ok("GET", f"/api/weddings/{wid}/guests")}


@pytest.fixture
def asha():
    return sign_up()


# ── The file ──────────────────────────────────────────────────────────────────
def test_the_empty_file_can_be_filled_in_and_uploaded(asha):
    wid, _, eid = new_wedding(asha)
    r = asha.get(f"/api/weddings/{wid}/guests/empty-file")
    book = load_workbook(io.BytesIO(r.content))
    assert [c.value for c in book["Guests"][1]] == HEAD and "Adult,Senior citizen,Child" in book["Guests"].data_validations.dataValidation[0].formula1
    assert "no guests" in check(asha, wid, r.content, 422)["detail"], "the examples are on another sheet and never become guests"
    for row in (["Meera", "Iyer", "Senior citizen"], ["Arjun", "Iyer", "Adult"], ["தியா", "Iyer", "Child"]):
        book["Guests"].append(row)
    out = io.BytesIO()
    book.save(out)
    found = check(asha, wid, out.getvalue())
    assert [(r["name"], r["ageCategory"], r["match"]) for r in found["rows"]] == [("Meera", "elderly", None), ("Arjun", "adult", None), ("தியா", "child", None)]
    assert found["errors"] == [] and names(asha, wid) == {}, "checking saves nothing"
    assert add(asha, wid, found["rows"]) == {"added": 3, "already": 0, "changed": 0}
    assert names(asha, wid)["தியா"]["attendance"][eid]["attendingStatus"] == "confirmed"
    csv = asha.get(f"/api/weddings/{wid}/guests/empty-file?kind=csv").content
    assert len(check(asha, wid, csv + "Ravi,Nair,adult\r\n".encode())["rows"]) == 1


@pytest.mark.parametrize("raw, reason", [
    (b"", "empty"),
    (b"Guest,Family,Age\nMeera,Iyer,Adult", "not in our format"),
    (b"Family name,Name,Who\nIyer,Meera,Adult", "not in our format"),
    (b"Name,Family name,Who,Phone\nMeera,Iyer,Adult,98", "not in our format"),
    (b"Meera,Iyer,Adult", "not in our format"),
    (b"Name,Family name,Who\n", "no guests"),
    (b"\xd0\xcf\x11\xe0" + b"x" * 600, "old or password-protected"),
    (b"PK\x03\x04 not really a zip", "cannot be opened"),
    (b"\x89PNG\r\n\x1a\n\0\0\0", "not an Excel or CSV file"),
    (b"Name,Family name,Who\n" + b"".join(b"G%d,F,Adult\n" % i for i in range(1001)), "at most 1,000"),
    (b"x" * 2_000_001, "too large"),
])
def test_a_file_in_another_format_is_refused_with_the_reason(asha, raw, reason):
    wid = new_wedding(asha)[0]
    r = asha.post(f"/api/weddings/{wid}/guests/check-file", content=raw, headers={"Content-Type": "application/octet-stream"})
    assert r.status_code in (413, 422) and r.json()["code"] == "WRONG_FILE" and reason in r.json()["detail"], r.text


def test_dangerous_excel_files_are_refused(asha):
    wid = new_wedding(asha)[0]
    raw = excel(["Meera", "Iyer", "Adult"])
    with_macro = io.BytesIO(raw)
    with zipfile.ZipFile(with_macro, "a") as z:
        z.writestr("xl/vbaProject.bin", b"x")
    assert "macros" in check(asha, wid, with_macro.getvalue(), 422)["detail"]
    bomb = io.BytesIO(raw)
    with zipfile.ZipFile(bomb, "a", zipfile.ZIP_DEFLATED) as z:
        z.writestr("xl/big.xml", b"0" * 41_000_000)
    assert len(bomb.getvalue()) < 200_000 and "too large" in check(asha, wid, bomb.getvalue(), 422)["detail"]
    laughs = b'<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "ha"><!ENTITY b "&a;&a;">]><workbook>&b;</workbook>'
    evil = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(raw)) as old, zipfile.ZipFile(evil, "w") as new:
        for n in old.namelist():
            new.writestr(n, laughs if n == "xl/workbook.xml" else old.read(n))
    assert "cannot be opened" in check(asha, wid, evil.getvalue(), 422)["detail"]


def test_every_mistake_is_named_with_its_row_and_nothing_is_added(asha):
    wid = new_wedding(asha)[0]
    found = check(asha, wid, excel(
        ["Meera", "Iyer", "Senior"], ["", "Iyer", "Adult"], ["Arjun", "Iyer", "Uncle"], ["Diya", "", "Child"], [], ["meera ", "IYER", "Adult"], ["Ravi", "Nair", ""], [12345, "Nair", "Adult"], ["Mala", "Nair", "Adult", "extra"],
    ))
    text = "\n".join(found["errors"])
    for part in ("Row 3: the name is missing", "Row 4: “Uncle”", "Row 5: Diya is a child", "Row 7: meera (IYER) is already in row 2", "Row 8: please say who Ravi is", "Row 9: “12345” is not a name", "Row 10: there is something to the right"):
        assert part in text, text
    assert found["errorCount"] == 7 and len(found["rows"]) == 1
    lost = check(asha, wid, "Name,Family name,Who\n????,Iyer,Adult".encode())
    assert "letters were lost" in lost["errors"][0]


def test_files_saved_in_other_ways_are_read(asha):
    wid = new_wedding(asha)[0]
    assert check(asha, wid, excel(["Meera", "Iyer", "ADULT"], title="Sheet1"))["rows"][0]["name"] == "Meera"
    assert check(asha, wid, "Name;Family name;Who\nRenée;Iyer;Adult".encode("cp1252"))["rows"][0]["name"] == "Renée"
    assert check(asha, wid, "Name\tFamily name\tWho\nதியா\tIyer\tAdult".encode("utf-16"))["rows"][0]["name"] == "தியா"
    quoted = check(asha, wid, 'name , FAMILY NAME,who,,\n"Iyer, Meera",Iyer,adult,,\n'.encode())
    assert quoted["rows"][0]["name"] == "Iyer, Meera"


def test_a_list_that_looks_odd_gets_a_note_but_is_not_refused(asha):
    wid = new_wedding(asha)[0]
    found = check(asha, wid, excel(*[[f"Person {chr(65 + i)}", "Sharma", "Adult"] for i in range(14)], ["Ravi", "", "Adult"], ["Diya", "Iyer", "Child"]))
    assert not found["errors"] and [("Sharma has 14" in n, "1 person has no family name" in n, "without an adult" in n) for n in found["notes"]] == [(False, True, False), (True, False, False), (False, False, True)]


# ── The same person twice ─────────────────────────────────────────────────────
def test_uploading_a_list_again_adds_only_the_new_people(asha):
    wid = new_wedding(asha)[0]
    first = check(asha, wid, excel(["Meera", "Iyer", "Adult"], ["Arjun", "Iyer", "Adult"]))["rows"]
    add(asha, wid, first)
    again = check(asha, wid, excel(["MEERA", "Iyer family", "Senior"], ["Arjun", "Iyer", "Adult"], ["Diya", "Iyer", "Child"], ["Meera", "Nair", "Adult"]))["rows"]
    assert [bool(r["match"]) for r in again] == [True, True, False, False], "Meera Nair is somebody else"
    assert add(asha, wid, again) == {"added": 2, "already": 2, "changed": 1}
    people = asha.ok("GET", f"/api/weddings/{wid}/guests")
    assert len(people) == 4 and sum(g["ageCategory"] == "elderly" for g in people) == 1, "the newer list corrected her age"
    again[0]["allowDuplicate"] = True
    assert add(asha, wid, again[:1])["added"] == 1
    assert asha.ok("GET", f"/api/weddings/{wid}/duplicates") == [], "the organizer said they are two people"


def test_adding_somebody_by_hand_who_is_on_the_list_asks_first(asha):
    wid = new_wedding(asha)[0]
    asha.ok("POST", f"/api/weddings/{wid}/guests", json={"name": "Arjun Iyer", "familyGroupName": "Iyer family"})
    r = asha.ok("POST", f"/api/weddings/{wid}/guests", 409, json={"name": "arjun", "familyGroupName": "Iyer"})
    assert r["code"] == "DUPLICATE" and "Arjun Iyer (Iyer family) is already on your list" in r["detail"]
    asha.ok("POST", f"/api/weddings/{wid}/guests", json={"name": "Arjun", "familyGroupName": "Iyer", "allowDuplicate": True})
    assert asha.ok("GET", f"/api/weddings/{wid}/duplicates") == []


def test_names_are_compared_the_way_people_write_them():
    one = lambda name, fam, n=[0]: n.__setitem__(0, n[0] + 1) or Guest(guestId=f"g{n[0]}", weddingId="w", name=name, familyGroupName=fam, createdAt="1")  # noqa: E731
    alike = lambda a, b: bool(same.pairs([one(*a), one(*b)]))  # noqa: E731
    assert alike(("Meera", "Iyer"), ("Meera Iyer", "Meera Iyer & family")) and alike(("Meera", "Iyer"), ("meera  iyer", None))
    assert alike(("Kavya Nair", "Nair"), ("Kavya Nair", "Meera Iyer & family")), "a wife may keep her own name"
    assert alike(("Arjun", "Iyer Madurai"), ("Arjun", "Iyer Madurai family"))
    assert not alike(("Arjun Iyer", "Iyer Madurai"), ("Arjun Iyer", "Iyer Chennai"))
    assert not alike(("Meera", "Iyer"), ("Meera", "Nair")) and not alike(("Meera", "Iyer"), ("Meera", "Kavya & family"))
    assert not alike(("கமல்", "Nair"), ("கமலா", "Nair")), "vowel signs are part of a Tamil name"
    unsure = same.pairs([one("Meera", None), one("Meera", "Iyer")])
    assert len(unsure) == 1 and unsure[0][2] is False


def test_a_reply_from_someone_on_the_list_becomes_one_person(asha):
    wid, _, eid = new_wedding(asha)
    asha.ok("POST", f"/api/events/{eid}/layout/apply-template", json={"template": "round_table", "guestCountHint": 30})
    add(asha, wid, [{"name": n, "familyGroupName": "Iyer"} for n in ("Meera", "Arjun", "Diya")] + [{"name": "Ravi", "familyGroupName": "Nair"}], attendingStatus="expected", keepFamilies=True)
    old = names(asha, wid)
    assert old["Meera"]["familyGroupId"] == old["Diya"]["familyGroupId"] and old["Ravi"]["familyGroupId"] is None
    asha.ok("PATCH", f"/api/guests/{old['Ravi']['guestId']}", json={"incompatibleGuestIds": [old["Meera"]["guestId"]]})
    asha.ok("PATCH", f"/api/weddings/{wid}/guests", json={"updates": [{"guestId": old["Meera"]["guestId"], "category": "Friends", "preferNearStage": True}]})
    room = asha.ok("GET", f"/api/events/{eid}/layout")
    seats = [s["seatId"] for o in room["objects"] for s in o["seats"]]
    asha.ok("PUT", f"/api/events/{eid}/rules", json={"rules": [{"ruleId": "r1", "kind": "near", "who": {"kind": "family", "value": old["Meera"]["familyGroupId"]}, "place": "stage"}]})
    asha.ok("PUT", f"/api/events/{eid}/layout", json={"assignments": {seats[0]: old["Meera"]["guestId"]}})

    token = asha.ok("GET", f"/api/weddings/{wid}/invitation")["token"]
    link = visitor().ok("POST", f"/api/invite/{token}/rsvp", json=family({"name": "Meera Iyer", "ageCategory": "elderly"}, "Arjun Iyer", events=[eid]))["editToken"]
    pairs = asha.ok("GET", f"/api/weddings/{wid}/duplicates")
    assert {(p["keep"]["name"], p["drop"]["name"], p["keep"]["replied"], p["sure"]) for p in pairs} == {("Meera Iyer", "Meera", True, True), ("Arjun Iyer", "Arjun", True, True)}
    assert asha.ok("GET", f"/api/weddings/{wid}/overview")["duplicates"] == 2
    assert asha.ok("POST", f"/api/weddings/{wid}/duplicates/join", json={"pairs": [{"a": p["keep"]["guestId"], "b": p["drop"]["guestId"]} for p in pairs]}) == []

    now = names(asha, wid)
    meera = now["Meera Iyer"]
    assert set(now) == {"Meera Iyer", "Arjun Iyer", "Diya", "Ravi"}
    assert meera["ageCategory"] == "elderly" and meera["category"] == "Friends" and meera["comfortPreferences"]["preferNearStage"] and meera["attendance"][eid]["attendingStatus"] == "confirmed"
    assert now["Ravi"]["incompatibleGuestIds"] == [meera["guestId"]], "kept-apart rules now name the person who stays"
    assert now["Diya"]["familyGroupId"] == meera["familyGroupId"], "the child who was only on the list stays with the family"
    assert asha.ok("GET", f"/api/events/{eid}/layout")["assignments"] == {seats[0]: meera["guestId"]}
    rules = asha.ok("GET", f"/api/weddings/{wid}/events")[0]["rules"]
    assert rules[0]["who"]["value"] == meera["familyGroupId"]
    assert visitor().ok("GET", f"/api/reply/{link}")["attendeeCount"] == 2, "their private link still works"


def test_two_replies_are_never_joined_and_different_people_are_remembered(asha):
    wid, _, eid = new_wedding(asha)
    token = asha.ok("GET", f"/api/weddings/{wid}/invitation")["token"]
    for _ in range(2):
        visitor().ok("POST", f"/api/invite/{token}/rsvp", json=family("Meera Iyer", events=[eid]))
    p = asha.ok("GET", f"/api/weddings/{wid}/duplicates")[0]
    ids = {"a": p["keep"]["guestId"], "b": p["drop"]["guestId"]}
    asha.ok("POST", f"/api/weddings/{wid}/duplicates/join", 409, json={"pairs": [ids]})
    assert asha.ok("POST", f"/api/weddings/{wid}/duplicates/different", json={"pairs": [ids]}) == []


# ── The two ways through, and who the guests are ──────────────────────────────
def test_an_organizer_with_a_list_gets_other_steps(asha):
    wid, _, eid = new_wedding(asha)
    home = lambda: asha.ok("GET", f"/api/weddings/{wid}/overview")  # noqa: E731
    assert [s["key"] for s in home()["steps"]] == ["event", "venue", "tables", "guests", "about", "plan", "publish"]
    asha.ok("PATCH", f"/api/weddings/{wid}", json={"guestSource": "list"})
    assert [s["key"] for s in home()["steps"]] == ["event", "venue", "guests", "about", "tables", "rules", "plan", "publish"]
    add(asha, wid, [{"name": "Meera", "familyGroupName": "Iyer"}, {"name": "Arjun", "familyGroupName": "Iyer"}, {"name": "Ravi"}], keepFamilies=True)
    assert home()["untoldFamilies"] == 2
    meera = names(asha, wid)["Meera"]["guestId"]
    asha.ok("PATCH", f"/api/weddings/{wid}/guests", json={"updates": [{"guestId": meera, "isCloseFamily": True}, {"guestId": names(asha, wid)["Ravi"]["guestId"], "category": "VIP"}]})
    assert home()["untoldFamilies"] == 0, "one person speaks for the family"
    asha.ok("PUT", f"/api/events/{eid}/rules", json={})
    assert {s["key"]: s["done"] for s in home()["steps"]}["rules"]


def test_the_head_count_for_the_caterer(asha):
    wid, _, _ = new_wedding(asha)
    add(asha, wid, [{"name": "A a", "ageCategory": "adult"}, {"name": "B b", "ageCategory": "elderly"}, {"name": "C c", "ageCategory": "child"}])
    add(asha, wid, [{"name": "D d"}, {"name": "E e", "ageCategory": "child"}], attendingStatus="expected")
    add(asha, wid, [{"name": "F f", "ageCategory": "child"}], attendingStatus="declined")
    row = asha.ok("GET", f"/api/weddings/{wid}/overview")["events"][0]
    assert row["ages"] == {"adult": 1, "elderly": 1, "child": 1} and row["agesWaiting"] == {"adult": 1, "elderly": 0, "child": 1}


# ── The organizer's own rules, through the API ────────────────────────────────
def test_own_rules_are_checked_saved_and_followed(asha):
    wid, _, eid = new_wedding(asha)
    asha.ok("POST", f"/api/events/{eid}/layout/apply-template", json={"template": "round_table", "guestCountHint": 40})
    add(asha, wid, [{"name": f"Bride {i}", "familyGroupName": f"B{i // 4}"} for i in range(12)] + [{"name": f"Groom {i}", "familyGroupName": f"G{i // 4}"} for i in range(12)], keepFamilies=True)
    people = names(asha, wid)
    asha.ok("PATCH", f"/api/weddings/{wid}/guests", json={"updates": [{"guestId": g["guestId"], "category": "Bride's side" if n.startswith("B") else "Groom's side"} for n, g in people.items()]})
    group = lambda v: {"kind": "group", "value": v}  # noqa: E731
    save = lambda status=200, **r: asha.ok("PUT", f"/api/events/{eid}/rules", status, json={"rules": [{"ruleId": "r1", **r}]})  # noqa: E731
    for bad in ({"kind": "near", "who": group("VIP")}, {"kind": "apart", "who": group("VIP")}, {"kind": "apart", "who": group("VIP"), "other": group("VIP")}, {"kind": "together", "who": group("VIP"), "other": group("Friends")},
                {"kind": "table", "who": group("VIP")}, {"kind": "table", "who": group("VIP"), "tableId": "nowhere"}, {"kind": "dance", "who": group("VIP")}):
        save(422, **bad)
    plan(asha, eid)
    assert save(kind="apart", who=group("Bride's side"), other=group("Groom's side"))["rulesCheckedAt"]
    status = asha.ok("GET", f"/api/events/{eid}/plan-status")
    result = plan(asha, eid)["result"]
    side = {}
    for a in result["assignments"]:
        side.setdefault(a["objectId"], set()).add(a["guestName"][0])
    assert result["status"] in ("OPTIMAL", "FEASIBLE") and all(len(s) == 1 for s in side.values())
    if not status["canPublish"]:
        assert any("must not share a table" in c["text"] for c in status["changes"])
    assert asha.ok("GET", f"/api/events/{eid}/plan-status")["changes"] == []

    table = next(o for o in asha.ok("GET", f"/api/events/{eid}/layout")["objects"] if o["seats"])
    save(kind="table", who={"kind": "family", "value": people["Bride 0"]["familyGroupId"]}, tableId=table["objectId"])
    result = plan(asha, eid)["result"]
    assert {a["guestName"] for a in result["assignments"] if a["objectId"] == table["objectId"]} == {f"Bride {i}" for i in range(4)}
    asha.ok("POST", f"/api/events/{eid}/layout/apply-template", json={"template": "long_table", "guestCountHint": 40})
    assert "no longer in the room" in " ".join(asha.ok("GET", f"/api/events/{eid}/plan-status")["warnings"])
    copy = asha.ok("POST", f"/api/events/{eid}/duplicate", json={"copyLayout": False})
    assert copy["rules"] == []


def test_a_table_kept_for_a_few_does_not_leave_the_others_standing(asha):
    wid, _, eid = new_wedding(asha)
    asha.ok("POST", f"/api/events/{eid}/layout/apply-template", json={"template": "round_table", "guestCountHint": 20, "seatsPerTable": 10})
    room = asha.ok("GET", f"/api/events/{eid}/layout")
    tables = [o for o in room["objects"] if o["seats"]]
    chairs = sum(len(t["seats"]) for t in tables)
    add(asha, wid, [{"name": f"Guest {i}"} for i in range(chairs)])
    vip = names(asha, wid)["Guest 0"]["guestId"]
    asha.ok("PATCH", f"/api/weddings/{wid}/guests", json={"updates": [{"guestId": vip, "category": "VIP"}]})
    asha.ok("PUT", f"/api/events/{eid}/rules", json={"rules": [{"ruleId": "r1", "kind": "table", "who": {"kind": "group", "value": "vip"}, "tableId": tables[0]["objectId"]}]})
    problem = asha.ok("GET", f"/api/events/{eid}/plan-status")["problems"][0]
    assert problem["code"] == "NOT_ENOUGH_SEATS" and "kept for certain guests" in problem["message"] and "9 chairs" in problem["message"]
    asha.ok("POST", f"/api/events/{eid}/layout/auto-fix")
    result = plan(asha, eid)["result"]
    assert result["assignedCount"] == chairs and [a["guestName"] for a in result["assignments"] if a["objectId"] == tables[0]["objectId"]] == ["Guest 0"]
