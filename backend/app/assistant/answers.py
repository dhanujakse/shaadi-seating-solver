"""What the chatbot answers by itself: free, at once, and without any AI service.

Numbers always come from the database, and steps always name the real buttons. An AI model is only asked when
the question is not understood here (see routes/assistant.py), so the chatbot keeps working when there is no
key, no credit left, or the free limit for today is used up.
"""
from __future__ import annotations

import difflib
import re
from dataclasses import dataclass, field
from datetime import date
from typing import Any, Callable, Dict, Iterable, List, Optional, Set, Tuple

from .. import same
from ..models import Event, Guest, User, Wedding
from ..parking import analyze_parking
from ..repo import repo
from ..routes import weddings as home
from ..solver.rules import capacity_of, guests_to_seat, status_for, tables_of

Link = Dict[str, str]
SHOWN = 10  # names in one answer


@dataclass
class Reply:
    key: str
    text: str
    links: List[Link] = field(default_factory=list)
    suggestions: List[str] = field(default_factory=list)
    sure: bool = True  # every word of the question was understood
    order: bool = False  # "delete Meera" rather than "how do I delete somebody?"
    language: str = "en"


# ── The words people use ──────────────────────────────────────────────────────
# English first, then Tamil and Hindi, in their own letters and as people type them in English letters.
WORDS: Dict[str, str] = {
    "how": "how do|how to|how can|how should|how does|how we|how i|steps|step by step|show me how|tell me how|where do i|where can i|i want to|i need to|want to|can i|can we|help me|eppadi|epdi|yepdi|எப்படி|kaise|कैसे",
    "many": "how many|how much|number of|no of|count|counts|total|totally|altogether|strength|headcount|head count|ethana|ethanai|evlo|evalavu|எத்தனை|எவ்வளவு|மொத்தம்|kitne|kitna|कितने|कितना|कुल",
    "who": "who|whom|which guests|which people|names of|name of|yaar|யார்|kaun|कौन",
    "where": "where|which table|what table|table number|which seat|which chair|enga|எங்கே|எங்க|kahan|कहाँ|कहां",
    "when": "when|what time|what date|which day|date|dates|time|timing|timings|schedule|eppo|எப்போது|kab|कब",
    "add": "add|adding|create|creating|make a new|new|insert|enter|include|register|put|set up|setup|mark|place|serkka|சேர்க்க|சேர்ப்பது|சேர்|jodna|जोड़ें|जोड़ना|जोड़",
    "delete": "delete|deleting|remove|removing|erase|take off|take out|get rid of|cancel|neekka|நீக்க|நீக்கு|நீக்குவது|hatana|हटाएं|हटाना|हटाओ",
    "change": "change|changing|edit|editing|update|updating|modify|correct|rename|move|moving|shift|swap|mathanum|மாற்ற|மாற்றுவது|badalna|बदलें|बदलना",
    "keep": "keep|arrange|make|generate|optimize|allocate|assign|give|let|start",
    "guest": "guest|guests|people|person|persons|member|members|attendee|attendees|invitee|invitees|somebody|someone|peru|per|பேர்|விருந்தினர்|விருந்தினர்கள்|mehman|log|मेहमान|मेहमानों|लोग",
    "family": "family|families|relative|relatives|குடும்பம்|परिवार",
    "kids": "kid|kids|child|children|childrens|baby|babies|kuzhandhai|kuzhandhaigal|குழந்தை|குழந்தைகள்|bacche|बच्चे|बच्चों",
    "seniors": "senior|seniors|senior citizen|senior citizens|elder|elders|elderly|old people|aged|बुजुर्ग",
    "adults": "adult|adults|grown ups",
    "age": "age|ages|age group",
    "coming": "coming|come|comes|attending|attend|attendance|confirmed|confirm|will be there|present|accepted|said yes|varanga|varuvanga|வராங்க|வருகிறார்கள்|வருவார்கள்|aa rahe|आ रहे|आएंगे|कन्फर्म",
    "notcoming": "not coming|not attending|cannot come|can t come|cant come|won t come|not come|declined|decline|said no|absent|rejected",
    "waiting": "not replied|not responded|no reply|no response|not answered|not confirmed|yet to reply|yet to confirm|didn t reply|did not reply|waiting|pending|awaiting|unconfirmed",
    "noseat": "no seat|no seats|no chair|without a seat|without seat|without seats|without a chair|without a table|not seated|unseated|unassigned|not have a seat|don t have a seat|need a seat|needs a seat|got no seat|seat missing",
    "seated": "seated|sitting|sits|sit|has a seat|have a seat|have seats|got a seat",
    "chair": "chair|chairs|seat|seats",
    "table": "table|tables|sofa|sofas|மேசை|மேஜை|मेज|टेबल",
    "room": "room|rooms|hall|layout|hall plan|floor plan|stage|mandap|entrance|exit|food counter|buffet|heater|walkway",
    "restroom": "restroom|restrooms|rest room|toilet|toilets|washroom|washrooms|bathroom|bathrooms|wc",
    "event": "event|events|function|functions|ceremony|ceremonies|programme|program|programs|celebration|celebrations",
    "venue": "venue|venues|address|location|marriage hall|mandapam",
    "wheelchair": "wheelchair|wheelchairs|wheel chair|wheel chairs|wheelchair users|wheelchair friendly|disabled|accessible|special needs",
    "vehicle": "parking|park|parked|car|cars|vehicle|vehicles|bike|bikes|two wheeler|two wheelers|bus|buses|van|vans",
    "food": "food|foods|meal|meals|eat|eating|cook|cater|caterer|catering|plates|lunch|dinner|breakfast|feast|sapadu|saapadu|சாப்பாடு|khana|खाना",
    "foodtype": "veg|non veg|nonveg|vegetarian|vegetarians|non vegetarian|allergy|allergies|menu|diet|jain food",
    "invite": "invitation|invitations|invite|inviting|qr|qr code|whatsapp|rsvp|scan|invitation link",
    "file": "excel|csv|spreadsheet|sheet|file|upload|uploading|import|bulk|many guests at once|whole list",
    "twice": "duplicate|duplicates|duplication|twice|repeated|same person|same name|added two times",
    "plan": "seating plan|seating arrangement|seating|arrangement|plan|seats plan",
    "again": "rearrange|re arrange|blink|blinks|blinking|flashing|arrange again",
    "stop": "stop taking replies|stop replies|close replies|stop the replies|take replies again|open replies",
    "publish": "publish|published|publishing|show the couple|share the plan",
    "print": "print|printing|download|pdf|export",
    "rule": "rule|rules|constraint|constraints|condition|conditions|checklist",
    "apart": "apart|separate|separately|not together|away from|not sit with|don t sit with|not share|keep away|fighting|enemies",
    "together": "together|same table|sit with|next to|beside",
    "near": "near|close to|nearby|prefer|prefers|preference|preferences|wish|wishes",
    "relation": "relation|relations|relationship|related|who are they|who is vip|who each family is|category|categories",
    "couple": "couple|bride and groom|passcode|couple login",
    "login": "login|log in|password|sign in|sign out|log out|logout|forgot password",
    "undo": "undo|earlier version|earlier versions|previous version|old version|go back|restore|mistake|by mistake",
    "why": "why|reason",
    "look3d": "3d|animation|characters|see them arrive|walking",
    "next": "what next|next step|next steps|next|what should i do|what do i do|what to do|what should we do|begin|getting started|get started|how to start|where to start|first step|stuck|confused|don t know|guide me|progress|what is left|whats left|remaining|initialize|initialise",
    "help": "help|what can you do|how can you help|who are you",
    "hello": "hi|hii|hello|hey|vanakkam|namaste|good morning|good afternoon|good evening|வணக்கம்|नमस्ते",
    "thanks": "thanks|thank you|thankyou|ok|okay|nandri|super|great|good|bye",
    "page": "walkthrough|walk through|walk me through|tour|overview|this page|this screen|this option|page|screen|here",
    "wedding": "wedding|weddings|marriage|marriages|kalyanam|shaadi|கல்யாணம்|शादी",
    "sample": "sample|demo|example wedding",
}
FILLER = set(
    "a an the of for in on to at is are am was were be been do does did done have has had having we our us i my me you your it its this that these those there here and or with from by please can "
    "could would will shall should may s t re ve ll d m all any some now so just also currently right today how what which list show tell give get see find check know want need about explain describe mean means work works their they them "
    "yet still enough button set space spaces forgot use uses using used details two three say tell said try own anyone anybody everyone everybody nobody already than again really actually tomorrow tonight he she his her as if up into onto inside one more each every another other others out going go if then than when after before not no yes sir madam app website application site bot chatbot vivahsthan vivah sthan "
    "க்கு என்னோட எனக்கு என் என்ன பண்ணிருக்காங்க பண்ண வேண்டும் இருக்காங்க ல இல் நான் ஒரு enna naan oru en ennoda ku la irukanga irukku "
    "मेरी मेरा मेरे में मैं की का के को से है हैं करें करना करूं और एक mein hai hain ka ki ke ko se ek लिए हमारे हमारी कृपया चाहिए liye".split()
)
KNOWN_EVENTS = "reception sangeet mehendi mehndi haldi baraat muhurtham muhurat engagement nichayathartham cocktail nalangu".split()

_BY_LENGTH = {
    concept: re.compile(r"(?<= )(?:" + "|".join(sorted((re.escape(w) for w in words.split("|")), key=len, reverse=True)) + r")(?= )")
    for concept, words in WORDS.items()
}
_SINGLE = {w for words in WORDS.values() for phrase in words.split("|") for w in phrase.split()} | FILLER
EVERY_WORD = _SINGLE | set(KNOWN_EVENTS)
_FIXABLE = sorted(w for w in EVERY_WORD if len(w) >= 5 and w.isascii())


def _n(count: int, one: str, many: str = "") -> str:
    return f"{count} {one if count == 1 else many or one + 's'}"


def _day(text: str) -> str:
    d = date.fromisoformat(text)
    return f"{d.day} {d:%B %Y}"


def _time(text: str) -> str:
    hour, minute = int(text[:2]), text[3:5]
    return f"{hour % 12 or 12}:{minute} {'AM' if hour < 12 else 'PM'}"


def _names(guests: List[Guest]) -> str:
    shown = ", ".join(g.name for g in guests[:SHOWN])
    return shown + (f" and {len(guests) - SHOWN} more" if len(guests) > SHOWN else "")


# ── Reading the question ──────────────────────────────────────────────────────
@dataclass
class Question:
    has: Set[str]
    left: List[str]  # words that were not understood
    events: List[Event]
    missing_event: str  # "haldi", when this wedding has no Haldi
    people: List[Guest]
    people_words: str
    group: str


def _labels(label: str) -> Set[str]:
    p = same.plain(label)
    return {p, p.replace(" s ", " "), p.replace(" s ", "s "), p.removesuffix("s"), f"{p}s"}


def read(message: str, events: List[Event], guests: List[Guest], groups: Iterable[str] = ()) -> Question:
    text = f" {same.plain(message)} "
    people_by_word: Dict[str, Set[str]] = {}
    for g in guests:
        for w in same.plain(f"{g.name} {g.familyGroupName or ''}").split():
            people_by_word.setdefault(w, set()).add(g.guestId)
    own_words = {w for e in events for w in same.plain(f"{e.name} {e.eventType}").split()} | {w for g in groups for form in _labels(g) for w in form.split()}

    # Small typing mistakes: "gests", "tabel"
    fixed = []
    for w in text.split():
        if len(w) >= 4 and w.isascii() and w.isalpha() and w not in _SINGLE and w not in people_by_word and w not in own_words:
            close = difflib.get_close_matches(w, _FIXABLE, n=1, cutoff=0.8)
            w = close[0] if close else w
        fixed.append(w)
    text = f" {' '.join(fixed)} "
    understood: Set[str] = set()

    # Events of this wedding: by full name, or by a word only one of them has ("reception")
    named = [e for e in events if f" {same.plain(e.name)} " in text]
    plain_words = set(WORDS["wedding"].split("|") + WORDS["event"].split("|") + ["night", "day", "party", "copy", "dinner", "lunch"])
    for e in events:
        if not named or e in named:
            words = set(same.plain(f"{e.name} {e.eventType}").split()) - plain_words - FILLER
            hit = {w for w in words if f" {w} " in text}
            understood |= hit | (set(same.plain(e.name).split()) if e in named else set())
            if hit and e not in named:
                named = [*named, e]
    missing = "" if named else next((w for w in KNOWN_EVENTS if f" {w} " in text), "")
    understood |= {missing} - {""}

    group = ""
    for label in [*groups, "Close family"]:
        hit = next((form for form in sorted(_labels(label), key=len, reverse=True) if form and f" {form} " in text), "")
        if hit:
            group, text = group or label, text.replace(f" {hit} ", " ")

    has: Set[str] = set()
    covered = [False] * len(text)
    for concept, pattern in _BY_LENGTH.items():
        for m in pattern.finditer(text):
            has.add(concept)
            covered[m.start():m.end()] = [True] * (m.end() - m.start())
    left = [m.group() for m in re.finditer(r"\S+", text) if not all(covered[m.start():m.end()]) and m.group() not in FILLER and m.group() not in understood]

    # What is still not understood may be somebody's name
    scores: Dict[str, int] = {}
    name_words = [w for w in left if w in people_by_word]
    for w in name_words:
        for gid in people_by_word[w]:
            scores[gid] = scores.get(gid, 0) + 1
    best = max(scores.values(), default=0)
    people = [g for g in guests if scores.get(g.guestId) == best] if best else []
    if best == len(name_words):
        left = [w for w in left if w not in name_words]
    else:
        people = []
    return Question(has, left, named, missing, people, " ".join(name_words).title(), group)


# ── Which answer fits ─────────────────────────────────────────────────────────
def choose(q: Question) -> str:
    """The key of one answer below, or nothing."""
    has = q.has
    h = has.__contains__
    asks = h("many") or h("who") or h("when") or (h("where") and not h("how"))
    does = h("add") or h("delete") or h("change")
    someone = h("guest") or h("family") or h("kids") or h("seniors") or h("adults") or bool(q.people) or bool(q.group)
    if h("page") and has <= {"page", "how", "help", "next", "why", "event", "keep", "wedding"} and not (someone or q.events):
        return "page"
    if h("foodtype"):
        return "food_type"
    if h("again"):
        return "rearrange"
    if h("stop"):
        return "stop_replies"
    if h("how") and not h("many") or does and not (h("many") or h("who")):
        key = _guide(has, q, someone)
        if key:
            return key
    if asks or not does:
        if h("noseat"):
            return "no_seat"
        if q.people and not h("many") and not (h("apart") or h("together") or h("near")):
            return "person"
        if h("why"):
            return "why_seat"
        if h("apart") or h("together") or h("near") or h("rule"):
            return _guide(has, q, someone)
        if h("waiting"):
            return "waiting"
        if h("notcoming"):
            return "not_coming"
        if h("twice"):
            return "twice"
        if h("wheelchair"):
            return "wheelchair"
        if h("vehicle"):
            return "parking"
        if h("food") and not h("table"):
            return "food"
        if h("restroom"):
            return "restroom"
        if h("many") and (h("chair") or h("table")) or h("seated") and not h("plan"):
            return "chairs"
        if h("publish") or h("print") or h("file") or h("undo") or h("look3d") or h("login") or h("couple") or h("plan") and not h("many"):
            return _guide(has, q, someone)
        if h("kids") or h("seniors") or h("adults") or h("age"):
            return "ages"
        if h("many") and h("wedding") and not (someone or h("coming")):
            return "weddings"
        if h("when") or h("venue") or h("event") and not (h("guest") or h("family") or h("coming")):
            return "events"
        if h("next"):
            return "next"
        if someone or h("coming") or h("many"):
            return "coming"
    key = _guide(has, q, someone)
    if key:
        return key
    if q.events and not q.left:
        return "same_again"
    return next((k for k in ("next", "help", "hello", "thanks") if h(k)), "")


def _guide(has: Set[str], q: Question, someone: bool) -> str:
    h = has.__contains__
    seats = h("table") or h("chair") or h("seated")
    if h("foodtype"):
        return "food_type"
    if h("sample"):
        return "sample_wedding"
    if h("twice"):
        return "twice"
    if h("file"):
        return "upload_list"
    if h("undo"):
        return "undo"
    if h("print"):
        return "print"
    if h("publish"):
        return "publish"
    if h("couple"):
        return "couple_login"
    if h("login"):
        return "sign_in"
    if h("apart"):
        return "keep_apart"
    if h("rule"):
        return "own_rule" if h("add") or h("change") or h("delete") else "rules"
    if h("near") or h("restroom") and someone:
        return "wishes"
    if h("together"):
        return "sit_together"
    if h("wheelchair"):
        return "wheelchair_seat"
    if h("restroom"):
        return "restroom"
    if h("relation") or q.group and h("how") and not (h("add") or h("delete") or h("change")):
        return "who_are_they"
    if h("why"):
        return "why_seat"
    if h("look3d"):
        return "look_3d"
    if h("delete"):
        if h("invite"):
            return "stop_replies"
        if someone:
            return "move_guest" if seats else "delete_guest"
        if h("table") or h("room") or h("chair"):
            return "delete_table"
        if h("event") or q.events:
            return "delete_event"
        return "delete_venue" if h("venue") else "delete_wedding" if h("wedding") else ""
    if h("change"):
        if someone and seats:
            return "move_guest"
        if someone or h("age") or h("coming"):
            return "change_guest"
        if h("table") or h("room") or h("chair"):
            return "change_room"
        if h("venue"):
            return "change_venue"
        if h("event") or h("when") or q.events:
            return "change_event"
        return "make_plan" if h("plan") else "settings" if h("wedding") else ""
    if h("add"):
        if someone and seats:
            return "move_guest"
        if h("table") or h("chair") or h("room"):
            return "add_table"
        if someone:
            return "add_guest"
        if h("plan"):
            return "make_plan"
        if h("venue"):
            return "add_venue"
        if h("event") or q.missing_event or q.events:
            return "add_event"
        if h("vehicle"):
            return "parking_spaces"
        if h("invite"):
            return "invite"
        return "add_wedding" if h("wedding") else ""
    if h("invite"):
        return "invite"
    if h("plan") or h("keep") and (seats or someone):
        return "make_plan"
    if h("vehicle"):
        return "parking_spaces"
    if h("table") or h("chair") or h("room"):
        return "add_table"
    if h("venue"):
        return "add_venue"
    return ""


# ── Steps, in the words on the screen ─────────────────────────────────────────
# key: (a question it answers, the steps, where the button leads, what the button says)
# Places: {g} Guests, {e} Events, {s} Seating, {i} Invitation, {p} Parking, {o} Settings, {w} all weddings, {l} the printable plan
GUIDES: Dict[str, Tuple[str, str, str, str]] = {
    "add_guest": (
        "How do I add a guest?",
        "To add one guest:\n1. Open Guests and choose “Add a guest”.\n2. Write the name. To seat a family together, tick “Prefer to sit together with selected family members” and choose them. The same family name alone does not group anybody.\n3. Choose the age, and whether they are coming.\n4. Choose “Add guest”.",
        "{g}?add=one", "Add a guest now",
    ),
    "upload_list": (
        "How do I upload my guest list?",
        "To add many guests at once:\n1. Open Guests and choose “Add a list”.\n2. Choose “Download the Excel file” and fill in Name, Family name and Who (Adult, Senior citizen or Child).\n3. Upload the file. If a row is wrong we tell you which one, and nothing is added until it is right.\n4. Then tell us who each family is to the couple.",
        "{g}?add=list", "Add a list now",
    ),
    "delete_guest": (
        "How do I delete a guest?",
        "To delete a guest:\n1. Open Guests and search for the name.\n2. Choose “Change” next to it.\n3. Go to the bottom and choose “Remove guest”. They leave every event, and their chair becomes free.",
        "{g}", "Open Guests",
    ),
    "change_guest": (
        "How do I change a guest's details?",
        "To change a guest:\n1. Open Guests and search for the name.\n2. If only their answer changed, choose Coming or Not coming next to the name.\n3. For anything else choose “Change”, then “Save”.\nIf their seat has to change, the “Rearrange the seats” button blinks.",
        "{g}", "Open Guests",
    ),
    "wishes": (
        "How do I seat someone near the restroom, entrance or stage?",
        "To seat somebody near the restroom, the entrance or the stage:\n1. Open Guests and choose “Change” next to the name.\n2. Tick “Should sit near a restroom”, “Should sit near the entrance” or “Should sit near the stage”, then “Save”.\n3. Open Seating and choose “Rearrange the seats”.\nFor a whole group, such as all friends, add a rule: Seating, “Check or change the rules”, “Add a rule”.",
        "{g}", "Open Guests",
    ),
    "who_are_they": (
        "How do I say who is VIP, friend or close family?",
        "To say who each family is to the couple:\n1. Open Guests and choose “Tell us about them”.\n2. Tap once for each family: close family, friend, VIP and so on.\nClose family and VIP guests are seated near the stage.",
        "{g}/about", "Tell us about them",
    ),
    "wheelchair_seat": (
        "How do I give someone a wheelchair-friendly seat?",
        "For a guest who uses a wheelchair:\n1. Open Guests, choose “Change” next to the name, and tick “Needs a wheelchair-friendly seat”.\n2. Open Seating and choose “Change the room”. Tap a table, then a chair, and tick “Wheelchair-friendly”.\nThe plan always gives these guests one of those chairs.",
        "{g}", "Open Guests",
    ),
    "keep_apart": (
        "How do I keep two guests apart?",
        "To keep people apart:\n• Two guests: open Guests, choose “Change” next to one of them, and add the other under “Must not share a table with”.\n• Two families or groups: open Seating, choose “Check or change the rules”, then “Add a rule” and “Never share a table”.",
        "{g}", "Open Guests",
    ),
    "sit_together": (
        "How do I seat two guests together?",
        "A family that answers one invitation together is seated together. For others:\n• A family you add yourself: open Guests, choose “Change” next to one of them, tick “Prefer to sit together with selected family members”, and choose the rest.\n• Friends: open Guests, choose “Change” next to one of them, and add the other under “Would like to sit with”.\n• Two families: open Seating, choose “Check or change the rules”, then “Add a rule” and “Share a table”.",
        "{g}", "Open Guests",
    ),
    "add_table": (
        "How do I add a table?",
        "To add a table, or anything else in the room:\n1. Open Seating. If the room is empty, pick a style first and we fill it for you.\n2. Choose “Change the room”.\n3. Under “Add to the room” tap Round table, Long table, Sofa, Stage, Entrance and so on.\n4. Drag it to its place. Tap it to change its name or the number of chairs.\n5. Choose “Finish changing the room”.",
        "{s}?room=1", "Change the room",
    ),
    "delete_table": (
        "How do I remove a table?",
        "To remove a table:\n1. Open Seating and choose “Change the room”.\n2. Tap the table, then “Remove”. Anybody who sat there needs a new seat.\n3. Choose “Finish changing the room”. “Undo” brings it back.",
        "{s}?room=1", "Change the room",
    ),
    "change_room": (
        "How do I change the room?",
        "To change the room:\n1. Open Seating and choose “Change the room”.\n2. Drag a piece to move it. Tap it to change its name, the number of chairs or its size, or to turn it.\n3. Choose “Finish changing the room”.",
        "{s}?room=1", "Change the room",
    ),
    "restroom": (
        "How do I mark the restroom?",
        "To mark a restroom:\n1. Open Seating and choose “Change the room”.\n2. Under “Add to the room” tap “Restroom”, and drag it to its place.\n3. Tick “Wheelchair-friendly” if it is.\nLater, tap a guest in the plan and choose “Show the way” to see the way to it.",
        "{s}?room=1", "Change the room",
    ),
    "make_plan": (
        "How do I make the seating plan?",
        "To make the seating plan:\n1. Open Seating and make sure the room has enough chairs.\n2. Choose “Make the seating plan”. It takes a few seconds. What must be kept comes first, then high, medium and low wishes.\n3. If people have seats already, you see the new plan first. Nothing changes until you choose “Confirm & Apply Proposed Arrangement”.\n4. Change what you like, then choose “Publish”.",
        "{s}", "Open Seating",
    ),
    "rearrange": (
        "Why is the button blinking?",
        "The button blinks when something changed after the plan was made: a new guest, somebody who is not coming any more, or a new wish.\nOpen Seating and choose “Rearrange the seats”. People who already have a good seat keep it as far as possible.",
        "{s}", "Open Seating",
    ),
    "move_guest": (
        "How do I move a guest to another table?",
        "To move somebody yourself:\n1. Open Seating and tap the person, or search for the name.\n2. Choose “Move to another chair” and tap a green chair, or pick a table under “Move to a table”.\n“Take off this chair” leaves them without a seat.",
        "{s}", "Open Seating",
    ),
    "why_seat": (
        "Why does a guest sit at that table?",
        "Open Seating and tap the person. Under “Why this place?” you see every reason, and what could be better.",
        "{s}", "Open Seating",
    ),
    "rules": (
        "What are the seating rules?",
        "These are always kept: one chair for each guest who is coming, no table gets too many people, wheelchair users get a wheelchair-friendly chair, and people who must not share a table never do.\nEverything else is a wish, and is tried in this order: high, then medium, then low. A low wish never wins over a higher one.\nOpen the rules to change how much each one matters, or to add your own. In Seating, “Everyone’s wishes and rules” shows all of them in one list.",
        "{s}?rules=1", "Open the rules",
    ),
    "own_rule": (
        "How do I add my own seating rule?",
        "To add a rule of your own:\n1. Open Seating and choose “Check or change the rules”.\n2. Choose “Add a rule”, pick who it is about and what they should do, then “Add this rule”.\n3. Save, and make the plan again.",
        "{s}?rules=1", "Open the rules",
    ),
    "publish": (
        "How do I publish the plan?",
        "To show the plan to the couple:\n1. Open Seating.\n2. Choose “Publish”. If you change something later, choose “Publish the changes”.\nUntil then, only you can see it.",
        "{s}", "Open Seating",
    ),
    "print": (
        "How do I print the plan?",
        "Open Seating and choose “Print or download”. You can list guests by table or by name, print it, or download it for Excel.",
        "{l}", "Print or download",
    ),
    "undo": (
        "How do I undo a mistake?",
        "In Seating, “Undo” takes back your last change, and “Earlier versions” brings back an older room and plan.\nA deleted guest, event or wedding cannot be brought back, so we always ask first.",
        "{s}", "Open Seating",
    ),
    "look_3d": (
        "How do I see the room in 3D?",
        "Open Seating and choose “See in 3D”. “See them arrive” shows the guests walking to their chairs. You need a seating plan first.",
        "{s}", "Open Seating",
    ),
    "add_event": (
        "How do I add an event?",
        "To add an event:\n1. Open Events and choose “Add an event”.\n2. Choose what it is, such as Reception or Sangeet, then the date, the time and the venue.\n3. Choose “Save event”.",
        "{e}?add=event", "Add an event now",
    ),
    "change_event": (
        "How do I change an event?",
        "Open Events and choose “Change” under the event. You can change its name, date, time and venue, then “Save event”.",
        "{e}", "Open Events",
    ),
    "delete_event": (
        "How do I delete an event?",
        "Open Events and choose “Delete” under the event. Its room, seating plan and replies are deleted too, and this cannot be undone.",
        "{e}", "Open Events",
    ),
    "add_venue": (
        "How do I add a venue?",
        "To add a venue:\n1. Open Events and choose “Add a venue”.\n2. Write its name and address, how many people it holds, and the parking spaces.\n3. Choose “Save venue”, then choose it in your event.",
        "{e}?add=venue", "Add a venue now",
    ),
    "change_venue": ("How do I change the venue?", "Open Events, go down to Venues, and choose “Change” under the venue.", "{e}", "Open Events"),
    "delete_venue": ("How do I delete a venue?", "Open Events, go down to Venues, and choose “Delete” under the venue. Your events stay.", "{e}", "Open Events"),
    "parking_spaces": (
        "How do I set the parking spaces?",
        "Open Parking and choose “Change the venue or its spaces”. We count the vehicles from the replies and tell you if there is not enough space.",
        "{p}", "Open Parking",
    ),
    "invite": (
        "How do I invite guests?",
        "To invite guests:\n1. Open Invitation.\n2. Choose “Share on WhatsApp”, or “Download picture” to print the QR code.\nEach family fills in one short form. They need no app and no login, and they appear in your guest list.",
        "{i}", "Open Invitation",
    ),
    "stop_replies": (
        "How do I stop taking replies?",
        "Open Invitation and choose “Stop taking replies”. You can take replies again at any time. “Make a new QR code” makes the old code stop working.",
        "{i}", "Open Invitation",
    ),
    "couple_login": (
        "How does the couple sign in?",
        "To make a login for the couple:\n1. Open Settings.\n2. Write a username under “Privacy & couple access” and choose “Create login”.\n3. Give them the passcode. It is shown only once.\nThey can look, but not change anything.",
        "{o}", "Open Settings",
    ),
    "settings": ("How do I change the wedding settings?", "Open Settings to manage account preferences, notifications, privacy, and couple access.", "{o}", "Open Settings"),
    "delete_wedding": ("How do I delete a wedding?", "Open the wedding, then Settings, and choose “Delete workspace” at the bottom. Everything in it is removed, and this cannot be undone.", "{o}", "Open Settings"),
    "add_wedding": (
        "How do I add a wedding?",
        "To add a wedding:\n1. Open “All weddings” and choose “Add a wedding”.\n2. Write the couple's names and the dates.\n3. Say how you know who is coming: “Ask guests with a QR code” or “I have my own list”.\n4. Choose “Add wedding”.",
        "{w}?add=1", "Add a wedding now",
    ),
    "sample_wedding": ("Can I try a sample wedding?", "Yes. Open “All weddings” and choose the sample wedding. It has 400 guests and two events, and you can change anything in it.", "{w}", "All weddings"),
    "sign_in": (
        "I forgot my password",
        "Choose “Sign out” at the top, then “Forgot password?” on the sign-in page. If you do not see it there, sending emails has not been set up for this website yet.\nThe couple gets a new passcode from the organizer, in Settings.",
        "", "",
    ),
    "food_type": (
        "How many vegetarians are there?",
        "We do not keep track of veg, non-veg or allergies, only of how many adults and children to cook for. A guest can write it under “Anything else?” in their reply.",
        "", "",
    ),
}
FOR_COUPLE = {"invite", "print", "sign_in", "food_type"}

# Answers that are looked up: a question each one answers
LOOKUPS: Dict[str, str] = {
    "coming": "How many people are coming?",
    "ages": "How many children are coming?",
    "food": "How many people do we need food for?",
    "waiting": "Who has not replied yet?",
    "not_coming": "Who is not coming?",
    "no_seat": "Who has no seat yet?",
    "chairs": "How many tables and chairs do we have?",
    "wheelchair": "How many guests use a wheelchair?",
    "parking": "Is there enough parking?",
    "twice": "Is anybody on my list twice?",
    "events": "Which events do we have, and when?",
    "next": "What should I do next?",
    "page": "How do I use this page?",
}
ASKS: Dict[str, str] = {**LOOKUPS, **{k: g[0] for k, g in GUIDES.items()}}

# What each page is for: (how its address ends, the text, what to ask next)
PAGES: List[Tuple[str, str, List[str]]] = [
    (r"/events", "This is Events. Here you add each celebration, with its date, time and venue.\n• “Add an event” is for the Reception, the Sangeet and so on.\n• “Add a venue” is for the place, how many people it holds, and its parking spaces.\n• “Change” and “Delete” are under each one.", ["add_event", "add_venue"]),
    (r"/guests/about", "Here you tell us who each family is to the couple.\n• Tap once for each family: close family, friend, VIP and so on.\n• Under “Where would they like to sit?” choose near the stage, the entrance or a restroom.\nThe seating plan uses this.", ["wishes", "make_plan"]),
    (r"/guests", "This is your guest list.\n• “Add a guest” is for one person, “Add a list” for an Excel file.\n• Choose Coming or Not coming next to a name when somebody tells you.\n• “Change” is for everything else, also to remove a guest.", ["add_guest", "upload_list", "delete_guest"]),
    (r"/invitation", "This is Invitation. It has one QR code and one link for all your guests.\n• “Share on WhatsApp” or “Download picture” to send it.\n• The replies appear on this page, and in your guest list.\n• “Make a new QR code” makes the old one stop working.", ["invite", "stop_replies"]),
    (r"/seating", "This is Seating, for one event at a time.\n1. “Change the room” adds tables, the stage, the entrance and restrooms.\n2. “Check or change the rules” is for people who must sit together or apart.\n3. “Make the seating plan” gives everyone a seat.\n4. Tap a person to see why they sit there, or to move them.\n5. “Publish” shows the plan to the couple.", ["add_table", "make_plan", "publish"]),
    (r"/parking", "This is Parking. It compares the vehicles we expect with the spaces at the venue.\n• We count them from the replies. You can add your own estimate.\n• “Change the venue or its spaces” is for the numbers of the venue.", ["parking", "parking_spaces"]),
    (r"/plan", "This is the finished plan, table by table. “Print” makes a paper copy, and “Download for Excel” makes a file.", ["print"]),
    (r"/settings", "This is Settings. Manage your account preferences, notifications, privacy, and couple access. “Delete workspace” is at the bottom.", ["settings", "couple_login"]),
]
COUPLE_CAN_ASK = ("coming", "ages", "food", "events", "parking")


# ── Answers ───────────────────────────────────────────────────────────────────
class Wed:
    """One wedding, read from the database when it is needed."""

    def __init__(self, wedding: Wedding, user: User, page_event: Optional[str], path: str = ""):
        self.path = path  # the page they are looking at
        self.wedding, self.user, self.is_couple = wedding, user, user.role != "organizer"
        wid = wedding.weddingId
        self.events, self.guests = repo.list_events(wid), repo.list_guests(wid)
        self.page_event = page_event
        self.base = f"/app/weddings/{wid}"

    def rows(self, events: List[Event], guests: Optional[List[Guest]] = None) -> List[Dict[str, Any]]:
        parties = repo.list_parties(self.wedding.weddingId)
        return [{**home._numbers(e, self.guests if guests is None else guests, self.room(e), parties), "room": self.room(e)} for e in events]

    def room(self, e: Event):
        return repo.get_layout(e.eventId) or home.empty_room(e)

    def to(self, place: str, event: Optional[Event] = None) -> str:
        e = event or next((e for e in self.events if e.eventId == self.page_event), None) or (self.events[0] if self.events else None)
        each = f"{self.base}/events/{e.eventId}" if e else ""
        return place.format(
            g=f"{self.base}/guests", e=f"{self.base}/events", i=f"{self.base}/invitation", o=f"{self.base}/settings", w="/app",
            s=f"{each}/seating" if each else f"{self.base}/events", p=f"{each}/parking" if each else f"{self.base}/events", l=f"{each}/plan" if each else f"{self.base}/events",
        )


def _link(label: str, to: str) -> Link:
    return {"label": label, "to": to}


def _guide_reply(key: str, w: Optional[Wed], q: Question, home_link: str = "/app") -> Reply:
    _, text, place, label = GUIDES[key]
    more = {
        "add_guest": ["upload_list", "delete_guest"], "upload_list": ["who_are_they", "twice"], "delete_guest": ["change_guest", "undo"], "add_table": ["delete_table", "restroom", "make_plan"],
        "make_plan": ["own_rule", "publish"], "publish": ["print", "couple_login"], "add_event": ["add_venue", "add_table"], "add_wedding": ["sample_wedding"],
    }.get(key, ["next"])
    ideas = [ASKS[k] for k in more]
    if w is None:
        if not place or place.startswith("{w}"):
            return Reply(key, text, [_link(label, place.format(w="/app"))] if place else [], ideas)
        return Reply(key, f"Open your wedding first.\n{text}", [_link("Open my wedding", home_link)] if home_link != "/app" else [], ideas)
    if w.is_couple and key not in FOR_COUPLE:
        return Reply(key, "Your organizer looks after this for you. Here you can share the invitation, see who is coming, and see the seating plan once it is published.", [], [LOOKUPS[k] for k in COUPLE_CAN_ASK[:3]])
    if key == "invite" and w.wedding.guestSource == "list":
        return Reply(key, "You chose “I have my own list” for this wedding, so guests are not asked to reply.", [] if w.is_couple else [_link("Open Settings", w.to("{o}"))], [])
    if key == "add_guest" and w.wedding.guestSource == "ask":
        text += "\nFamilies can also add themselves with your QR code, under Invitation."
    event = q.events[0] if q.events else None
    if not w.events and place[:3] in ("{s}", "{p}", "{l}"):
        return Reply(key, f"Add an event first, because every event has its own room.\n{text}", [_link("Add an event now", w.to("{e}?add=event"))], ideas)
    if place == "{l}" and event is None and w.is_couple:
        event = next((e for e in w.events if e.publishedVersion), None)
    links = [_link(label, w.to(place, event))] if place else []
    if key in ("delete_guest", "change_guest", "wishes", "keep_apart", "sit_together", "wheelchair_seat") and len(q.people) == 1:
        links = [_link(f"Open {q.people[0].name}", w.to("{g}") + f"?guest={q.people[0].guestId}")]
    return Reply(key, text, links, ideas)


def _of_these(w: Wed, q: Question) -> Tuple[List[Guest], str]:
    """The guests a question is about: everybody, one group, or everybody with a certain name."""
    if q.group == "Close family":
        return [g for g in w.guests if g.isCloseFamily], "close family"
    if q.group:
        return [g for g in w.guests if same.plain(g.category) == same.plain(q.group)], q.group
    if q.people:
        return q.people, q.people_words
    return w.guests, ""


def _coming(w: Wed, q: Question, events: List[Event]) -> Reply:
    guests, who = _of_these(w, q)
    lines = []
    for r in w.rows(events, guests):
        p, adults, kids = r["people"], r["ages"]["adult"] + r["ages"]["elderly"], r["ages"]["child"]
        line = f"{r['event'].name}: {_n(p['confirmed'], 'person is', 'people are')} coming"
        line += f" ({_n(adults, 'adult')} and {_n(kids, 'child', 'children')})." if p["confirmed"] else "."
        if p["waiting"]:
            line += f" {_n(p['waiting'], 'person has', 'people have')} not replied yet."
        if p["declined"]:
            line += f" {_n(p['declined'], 'is', 'are')} not coming."
        lines.append(line)
    total = f"{who}: {_n(len(guests), 'person', 'people')} on the list." if who else f"Your guest list has {_n(len(guests), 'person', 'people')} in total."
    links = [] if w.is_couple else [_link("Open Guests", w.to("{g}"))]
    return Reply("coming", "\n".join([total, *lines]), links, [LOOKUPS["ages"], LOOKUPS["food"]] + ([] if w.is_couple else [LOOKUPS["waiting"]]))


def _ages(w: Wed, q: Question, events: List[Event]) -> Reply:
    guests, who = _of_these(w, q)
    wanted = [k for k, concept in (("adult", "adults"), ("elderly", "seniors"), ("child", "kids")) if concept in q.has] or ["adult", "elderly", "child"]
    words = {"adult": ("adult", "adults"), "elderly": ("senior", "seniors"), "child": ("child", "children")}
    lines = []
    for r in w.rows(events, guests):
        now, later = r["ages"], r["agesWaiting"]
        parts = [_n(now[k], *words[k]) for k in wanted]
        line = f"{r['event'].name}: {' and '.join([', '.join(parts[:-1]), parts[-1]] if len(parts) > 1 else parts)} coming."
        more = sum(later[k] for k in wanted)
        lines.append(line + (f" {more} more {'has' if more == 1 else 'have'} not replied yet." if more else ""))
    return Reply("ages", "\n".join(([f"{who}:"] if who else []) + lines), [], [LOOKUPS["coming"], LOOKUPS["food"]])


def _food(w: Wed, q: Question, events: List[Event]) -> Reply:
    lines = []
    for r in w.rows(events):
        now, later = r["ages"], r["agesWaiting"]
        total, most = sum(now.values()), sum(now.values()) + sum(later.values())
        line = f"{r['event'].name}: food for {_n(total, 'person', 'people')}, {_n(now['adult'] + now['elderly'], 'adult')} and {_n(now['child'], 'child', 'children')}."
        lines.append(line + (f" If everyone who has not replied comes too: {most}." if most > total else ""))
    return Reply("food", "\n".join(lines), [_link("Copy it for the caterer", w.base)], [LOOKUPS["coming"]])


def _by_answer(w: Wed, q: Question, events: List[Event], key: str) -> Reply:
    guests, who = _of_these(w, q)
    lines = []
    for e in events:
        them = [g for g in guests if (status_for(g, e.eventId) == "declined") == (key == "not_coming") and (key == "not_coming" or status_for(g, e.eventId) != "confirmed")]
        if key == "waiting":
            head = f"{e.name}: {_n(len(them), 'person has', 'people have')} not replied yet" if them else f"{e.name}: everybody has replied"
        else:
            head = f"{e.name}: {_n(len(them), 'person is', 'people are')} not coming" if them else f"{e.name}: nobody has said no"
        lines.append(head + (f": {_names(them)}." if them and not w.is_couple else "."))
    return Reply(key, "\n".join(([f"{who}:"] if who else []) + lines), [] if w.is_couple else [_link("Open Guests", w.to("{g}"))], [LOOKUPS["coming"]])


def _seats(w: Wed, q: Question, events: List[Event], key: str) -> Reply:
    if w.is_couple:
        out = [e for e in events if e.publishedVersion]
        if not out:
            return Reply(key, "The seating plan is not published yet. You will see it here as soon as your organizer publishes it.")
        return Reply(key, "\n".join(f"{e.name}: the seating plan is ready." for e in out), [_link(f"See {e.name}", w.to("{l}", e)) for e in out[:3]])
    lines, first = [], None
    for e in events:
        room = w.room(e)
        tables, seated = tables_of(room), set(room.assignments.values())
        need = guests_to_seat(w.guests, e)
        without = [g for g in need if g.guestId not in seated]
        if not tables:
            lines.append(f"{e.name}: there are no tables in the room yet.")
            first = first or e
            continue
        chairs = sum(capacity_of(t) for t in tables)
        if key == "chairs":
            lines.append(f"{e.name}: {_n(len(tables), 'table')} with {_n(chairs, 'chair')}. {len(need) - len(without)} of {_n(len(need), 'guest')} {'has' if len(need) == 1 else 'have'} a seat.")
        else:
            lines.append(f"{e.name}: {_n(len(without), 'guest has', 'guests have')} no seat yet: {_names(without)}." if without else f"{e.name}: everyone who is coming has a seat.")
        if without or len(need) > chairs:
            first = first or e
    return Reply(key, "\n".join(lines), [_link("Open Seating", w.to("{s}", first or events[0]))], [ASKS["add_table"], ASKS["make_plan"]])


def _wheelchair(w: Wed, q: Question, events: List[Event]) -> Reply:
    lines = []
    for r in w.rows(events):
        need, there = r["accessible"]["needed"], r["accessible"]["available"]
        line = f"{r['event'].name}: {_n(need, 'guest needs', 'guests need')} a wheelchair-friendly chair."
        lines.append(line + ("" if w.is_couple else f" The room has {there}." if there >= need else f" The room has only {there}, so {_n(need - there, 'chair is', 'chairs are')} missing."))
    return Reply("wheelchair", "\n".join(lines), [], [] if w.is_couple else [ASKS["wheelchair_seat"]])


def _parking(w: Wed, q: Question, events: List[Event]) -> Reply:
    parties, venues = repo.list_parties(w.wedding.weddingId), {v.venueId: v for v in repo.list_venues(w.wedding.weddingId)}
    lines = []
    for e in events:
        others = [(o, repo.get_parking(o.eventId)) for o in w.events if o.eventId != e.eventId and o.venueId and o.venueId == e.venueId]
        a = analyze_parking(e, venues.get(e.venueId or ""), repo.get_parking(e.eventId), others, w.guests, parties)
        d = a.directDemand
        parts = [_n(n, *words) for n, words in ((d.cars, ("car",)), (d.twoWheelers, ("two-wheeler",)), (d.buses, ("bus", "buses")), (d.vans, ("van",))) if n]
        line = f"{e.name}: {', '.join(parts) if parts else 'no vehicles'} expected."
        serious = [p.message for p in a.warnings if p.severity != "info"]
        if not e.venueId:
            line += " Choose a venue to see if there is enough parking."
        else:
            line += f" {' '.join(serious[:2])}" if serious else " There is enough parking."
        lines.append(line)
    return Reply("parking", "\n".join(lines), [_link("Open Parking", w.to("{p}", events[0]))], [LOOKUPS["coming"]] if w.is_couple else [ASKS["parking_spaces"]])


def _events(w: Wed, q: Question, events: List[Event]) -> Reply:
    venues = {v.venueId: v for v in repo.list_venues(w.wedding.weddingId)}
    lines = [
        f"{e.name}: {_day(e.date)}, {_time(e.startTime)} to {_time(e.endTime)}" + (f", {venues[e.venueId].name}" if e.venueId in venues else ", no venue chosen yet") + "."
        for e in events
    ]
    return Reply("events", "\n".join(lines), [] if w.is_couple else [_link("Open Events", w.to("{e}"))], [LOOKUPS["coming"]] + ([] if w.is_couple else [ASKS["add_event"]]))


def _twice(w: Wed, q: Question, events: List[Event]) -> Reply:
    pairs = same.pairs(w.guests)
    if not pairs:
        return Reply("twice", "Nobody is on your list twice. When you add somebody whose name is already there, we ask you first.", [], [LOOKUPS["coming"]])
    names = ", ".join(a.name for a, _, _ in pairs[:SHOWN]) + (f" and {len(pairs) - SHOWN} more" if len(pairs) > SHOWN else "")
    return Reply("twice", f"{_n(len(pairs), 'person', 'people')} may be on your list twice: {names}.\nOpen Guests, choose “Look at them”, then “Same person” or “Different people”.", [_link("Open Guests", w.to("{g}"))])


def _person(w: Wed, q: Question, events: List[Event]) -> Reply:
    if w.is_couple:
        return _seats(w, q, events, "chairs")
    if len(q.people) > 5:
        lines = [f"{_n(len(q.people), 'person matches', 'people match')} “{q.people_words}”: {_names(q.people)}.", "Write the full name to see one person."]
        return Reply("person", "\n".join(lines), [_link("Open Guests", w.to("{g}"))])
    rooms = [(e, {gid: t.label for t in tables_of(w.room(e)) for s in t.seats if (gid := w.room(e).assignments.get(s.seatId))}) for e in events]
    lines = []
    for g in q.people:
        each = []
        for e, table in rooms:
            answer = {"confirmed": "coming", "declined": "not coming"}.get(status_for(g, e.eventId), "no reply yet")
            each.append(f"{e.name}: {answer}" + (f", sits at {table[g.guestId]}" if g.guestId in table else ", no seat yet" if answer == "coming" else "") + ".")
        family = f" ({g.familyGroupName})" if g.familyGroupName and same.plain(g.familyGroupName) not in same.plain(g.name) else ""
        lines += [f"{g.name}{family}", *each]
    return Reply("person", "\n".join(lines), [_link(f"Open {g.name}", w.to("{g}") + f"?guest={g.guestId}") for g in q.people[:3]], [ASKS["move_guest"]])


def next_step(w: Wed) -> Reply:
    """Where the organizer is on the to-do list of the home screen, and what comes now."""
    if w.is_couple:
        return Reply("next", "Share the invitation with your guests and watch the replies come in. The seating plan appears here when your organizer publishes it.", [] if w.wedding.guestSource == "list" else [_link("Open Invitation", w.to("{i}"))], [LOOKUPS[k] for k in COUPLE_CAN_ASK[:3]])
    data = home.overview(w.wedding, w.user)
    steps, rows = data["steps"], data["events"]
    changed = next((r for r in rows if r["plan"].changeCount), None)
    if changed:
        n = changed["plan"].changeCount
        return Reply("next", f"{_n(n, 'seat needs', 'seats need')} to change for {changed['event'].name}. Open Seating and choose “Rearrange the seats”.", [_link("Open Seating", w.to("{s}", changed["event"]))], [ASKS["rearrange"]])
    todo = [s for s in steps if not s["done"]]
    if not todo:
        return Reply("next", "Everything is done. You can print the plan, or change anything at any time.", [_link("Print or download", w.to("{l}"))], [ASKS["print"], LOOKUPS["food"]])
    listed = "\n".join(f"{'✓' if s['done'] else '•'} {s['title']}" for s in steps)
    how = {"event": "add_event", "venue": "add_venue", "guests": "upload_list" if w.wedding.guestSource == "list" else "invite", "about": "who_are_they", "tables": "add_table", "rules": "rules", "plan": "make_plan", "publish": "publish"}[todo[0]["key"]]
    return Reply("next", f"Next: {todo[0]['title']}. {todo[0]['hint']}\n\n{listed}", [_link("Take me there", todo[0]["link"])], [ASKS[how]])


def this_page(w: Wed) -> Reply:
    found = None if w.is_couple else next((p for p in PAGES if re.search(p[0] + "/?$", w.path)), None)
    if not found:  # the home page of the wedding, and everything the couple sees
        return next_step(w)
    return Reply("page", found[1], [], [ASKS[k] for k in found[2]])


LOOK: Dict[str, Callable[[Wed, Question, List[Event]], Reply]] = {
    "coming": _coming, "ages": _ages, "food": _food, "wheelchair": _wheelchair, "parking": _parking, "events": _events, "twice": _twice, "person": _person,
    "waiting": lambda w, q, e: _by_answer(w, q, e, "waiting"), "not_coming": lambda w, q, e: _by_answer(w, q, e, "not_coming"),
    "no_seat": lambda w, q, e: _seats(w, q, e, "no_seat"), "chairs": lambda w, q, e: _seats(w, q, e, "chairs"),
}
ONLY_ORGANIZER = {"twice"}


def starters(w: Optional[Wed], has_weddings: bool = False) -> List[str]:
    if w is None:
        return [ASKS["add_wedding"], ASKS["sample_wedding"]] + (["How many weddings do I have?"] if has_weddings else [])
    if w.is_couple:
        return [LOOKUPS[k] for k in COUPLE_CAN_ASK]
    if not w.guests:
        return [LOOKUPS["next"], LOOKUPS["page"], ASKS["upload_list" if w.wedding.guestSource == "list" else "invite"], ASKS["add_guest"], ASKS["add_table"]]
    return [LOOKUPS["next"], LOOKUPS["page"], LOOKUPS["coming"], LOOKUPS["ages"], LOOKUPS["no_seat"], ASKS["add_guest"], ASKS["delete_guest"], ASKS["add_table"]]


def reply(key: str, w: Wed, q: Question) -> Reply:
    """One answer, by its key."""
    if key in ("hello", "help", "thanks"):
        text = {
            "hello": f"Hello{' ' + w.user.name.split()[0] if w.user.name and not w.is_couple else ''}! What would you like to know?",
            "help": "I can count your guests, find out where somebody sits, and show you how to do things here, step by step. For example:",
            "thanks": "You are welcome. Ask me any time.",
        }[key]
        return Reply(key, text, [], [] if key == "thanks" else starters(w)[:5])
    if key == "next":
        return next_step(w)
    if key == "page":
        return this_page(w)
    if key == "weddings":
        return workspace_reply(key, w.user, q)
    if key in GUIDES:
        return _guide_reply(key, w, q)
    if q.missing_event:
        return Reply(key, f"There is no {q.missing_event.title()} in this wedding yet." + (f" You have: {', '.join(e.name for e in w.events)}." if w.events else ""), [] if w.is_couple else [_link("Add an event now", w.to("{e}?add=event"))], [])
    if not w.events:
        return Reply(key, f"There are no events yet, so nobody could reply. Your guest list has {_n(len(w.guests), 'person', 'people')}.", [] if w.is_couple else [_link("Add an event now", w.to("{e}?add=event"))], [] if w.is_couple else [ASKS["add_event"]])
    if w.is_couple and key in ONLY_ORGANIZER:
        return _guide_reply("add_guest", w, q)
    return LOOK[key](w, q, q.events or w.events)


# ── Numbers in Tamil and Hindi ────────────────────────────────────────────────
_TAMIL = set("ethana ethanai evlo evalavu varanga varuvanga peru eppadi epdi yepdi kuzhandhai kuzhandhaigal sapadu saapadu irukanga ennoda eppo".split())
_HINDI = set("kitne kitna kaise bacche mehman kahan khana rahe".split())
IN_WORDS = ("coming", "ages", "food", "waiting", "not_coming", "chairs", "no_seat")


def language_of(message: str) -> str:
    """ "ta" or "hi", also when it is typed in English letters. Otherwise "en"."""
    if re.search(r"[\u0B80-\u0BFF]", message):
        return "ta"
    if re.search(r"[\u0900-\u097F]", message):
        return "hi"
    words = set(same.plain(message).split())
    return "ta" if words & _TAMIL else "hi" if words & _HINDI else "en"


def in_their_language(key: str, w: Wed, q: Question, language: str) -> str:
    """The numbers people ask for most, in short sentences. Steps stay in English, like the buttons on the screen."""
    if language == "en" or key not in IN_WORDS or q.missing_event or not w.events or w.is_couple and key in ("chairs", "no_seat"):
        return ""
    ta = language == "ta"
    guests, who = _of_these(w, q)
    lines = []
    if who and key not in ("chairs", "no_seat", "food"):
        lines.append(f"{who}: {len(guests)} பேர்." if ta else f"{who}: {len(guests)} लोग।")
    elif key == "coming":
        lines.append(f"விருந்தினர் பட்டியலில் மொத்தம் {len(guests)} பேர்." if ta else f"मेहमानों की सूची में कुल {len(guests)} लोग हैं।")
    for r in w.rows(q.events or w.events, w.guests if key == "food" else guests):
        p, ages = r["people"], r["ages"]
        coming, kids = sum(ages.values()), ages["child"]
        split = f"பெரியவர்கள் {coming - kids}, குழந்தைகள் {kids}" if ta else f"बड़े {coming - kids}, बच्चे {kids}"
        waiting = f"{p['waiting']} பேர் இன்னும் பதில் சொல்லவில்லை." if ta else f"{p['waiting']} लोगों ने अभी जवाब नहीं दिया है।"
        absent = f"{p['declined']} பேர் வரவில்லை." if ta else f"{p['declined']} लोग नहीं आ रहे हैं।"
        if key == "coming":
            line = f"{p['confirmed']} பேர் வருகிறார்கள் ({split})." if ta else f"{p['confirmed']} लोग आ रहे हैं ({split})।"
            line += (f" {waiting}" if p["waiting"] else "") + (f" {absent}" if p["declined"] else "")
        elif key == "ages":
            each = (("adults", "பெரியவர்கள்", "वयस्क", ages["adult"]), ("seniors", "முதியவர்கள்", "बुज़ुर्ग", ages["elderly"]), ("kids", "குழந்தைகள்", "बच्चे", kids))
            parts = ", ".join(f"{tamil if ta else hindi} {n}" for concept, tamil, hindi, n in each if concept in q.has or not q.has & {"adults", "seniors", "kids"})
            line = f"வருபவர்கள்: {parts}." if ta else f"आने वाले: {parts}।"
        elif key == "food":
            line = f"{coming} பேருக்கு சாப்பாடு ({split})." if ta else f"{coming} लोगों के लिए खाना ({split})।"
        elif key in ("waiting", "not_coming"):
            line = waiting if key == "waiting" else absent
        else:
            tables, seated = tables_of(r["room"]), set(r["room"].assignments.values())
            chairs, without = sum(capacity_of(t) for t in tables), sum(g.guestId not in seated for g in guests_to_seat(w.guests, r["event"]))
            line = (f"{len(tables)} மேசைகள், {chairs} நாற்காலிகள். " if ta else f"{len(tables)} मेज़, {chairs} कुर्सियाँ। ") if key == "chairs" else ""
            line += f"{without} பேருக்கு இன்னும் இடம் இல்லை." if ta else f"{without} मेहमानों को अभी सीट नहीं मिली है।"
        lines.append(f"{r['event'].name}: {line}")
    return "\n".join(lines)


def find(message: str, w: Wed, last_key: str = "") -> Tuple[Optional[Reply], Question]:
    """The answer to a question in somebody's own words, if it is one we know."""
    q = read(message, w.events, w.guests, w.wedding.customGroupLabels)
    key = choose(q)
    if key == "same_again":  # "and for the Sangeet?"
        key = last_key if last_key in LOOK else "coming"
    if "where" in q.has and q.left and not q.people and not w.is_couple and q.has <= {"where", "seated", "table", "chair", "guest", "family"}:
        name = " ".join(q.left).title()
        return Reply("nobody", f"I could not find “{name}” on your guest list. Is it written in another way?", [_link("Open Guests", w.to("{g}"))]), q
    if not key:
        return None, q
    r = reply(key, w, q)
    r.sure, language = not q.left, language_of(message)
    words = in_their_language(r.key, w, q, language)
    if words:
        r.text, r.language = words, language
    r.order = not (q.has & {"how", "many", "who", "when", "where", "why"}) and bool(q.has & {"add", "delete", "change", "keep", "near", "apart", "together"})
    return r, q


# ── Before a wedding is opened ────────────────────────────────────────────────
def workspace_reply(key: str, user: User, q: Question) -> Reply:
    mine = repo.list_weddings(user.username) if user.role == "organizer" else []
    links = [_link(f"Open {w.name}", f"/app/weddings/{w.weddingId}") for w in mine[:4]]
    if key == "weddings":
        text = f"You have {_n(len(mine), 'wedding')}: {', '.join(f'{w.name} ({_day(w.startDate)})' for w in mine[:SHOWN])}." if mine else "You have no weddings yet."
        return Reply(key, text, links or [_link("Add a wedding now", "/app?add=1")], [])
    if key in ("hello", "help", "thanks"):
        return Reply(key, {"hello": "Hello! What would you like to do?", "help": "I can show you how to do things here, step by step. Open a wedding and I can also count your guests.", "thanks": "You are welcome. Ask me any time."}[key], links, [] if key == "thanks" else starters(None, bool(mine)))
    if key == "page":
        ways = "Choose one to open it, or “Add a wedding” for a new one." if mine else "Choose “Add a wedding” to begin, or look around a sample wedding first."
        return Reply(key, f"This page shows all your weddings. {ways}\nYou can also write the names and the date to me, like this: Arjun & Meera, 27 December {date.today().year + 1}", links, [ASKS["add_wedding"], ASKS["sample_wedding"]])
    if key in GUIDES:
        return _guide_reply(key, None, q, links[0]["to"] if len(links) == 1 else "/app")
    if not mine:
        return Reply(key, "Start with your wedding: we only need the couple's names and the date. Or look around a sample wedding with 400 guests first.", [_link("Add a wedding now", "/app?add=1")], [ASKS["sample_wedding"]])
    return Reply(key, "Open one of your weddings, and ask me again there.", links, [])


def find_in_workspace(message: str, user: User) -> Tuple[Optional[Reply], Question]:
    q = read(message, [], [])
    key = choose(q)
    if not key and q.has & {"wedding"}:
        key = "weddings"
    if not key:
        return None, q
    r = workspace_reply(key, user, q)
    r.sure = not q.left
    r.order = not (q.has & {"how", "many", "who", "when", "where", "why"}) and bool(q.has & {"add", "delete", "change", "keep"})
    return r, q


def not_understood(nearest: Optional[Reply], usual: List[str]) -> Reply:
    ideas = ([ASKS[nearest.key]] if nearest and nearest.key in ASKS else []) + usual
    return Reply("unknown", "I am not sure what you mean. Did you want one of these?", [], list(dict.fromkeys(ideas))[:5])
