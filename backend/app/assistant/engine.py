"""Deterministic, zero-AI assistant grounded in VivahSthan product knowledge & live database tools."""
from __future__ import annotations

import re
from datetime import date, datetime
from typing import Any, Dict, List, Optional, Tuple

from ..models import AssistantPendingAction, Event, Guest, User, Wedding
from ..repo import repo
from ..routes import weddings as wedding_routes
from . import tools


def _detect_lang(text: str, preferred: str = "auto") -> str:
    if preferred in ("en", "ta", "hi"):
        return preferred
    if re.search(r"[\u0B80-\u0BFF]", text):
        return "ta"
    if re.search(r"[\u0900-\u097F]", text):
        return "hi"
    low = text.lower()
    if any(w in low for w in ("ethanai", "ethana", "yethana", "epdi", "eppadi", "pannirukanga", "irukanga", "ennoda", "sollunga")):
        return "ta"
    if any(w in low for w in ("kitne", "kaise", "kahan", "kab", "mehmaan", "shaadi", "batao", "kya hai")):
        return "hi"
    return "en"


def _find_event_in_text(text: str, events: List[Event]) -> Optional[str]:
    low = re.sub(r"[^a-z0-9\s]", " ", text.lower())
    for ev in events:
        ev_low = re.sub(r"[^a-z0-9\s]", " ", ev.name.lower()).strip()
        if ev_low and ev_low in low:
            return ev.name
        for tok in ev_low.split():
            if len(tok) >= 4 and tok in low:
                return ev.name
    for alias in ("reception", "sangeet", "mehendi", "mehndi", "haldi", "ceremony", "baraat", "roka", "engagement", "dinner"):
        if alias in low:
            for ev in events:
                if alias[:5] in ev.name.lower() or alias[:5] in ev.eventType.lower():
                    return ev.name
    return None


def _find_group_in_text(text: str, wedding: Wedding) -> Optional[str]:
    low = text.lower()
    for lbl in wedding.customGroupLabels:
        if lbl.lower() in low:
            return lbl
    if any(k in low for k in ("bride", "dulhan", "மணமகள்")):
        for lbl in wedding.customGroupLabels:
            if "bride" in lbl.lower():
                return lbl
        return "Bride's side"
    if any(k in low for k in ("groom", "dulha", "மணமகன்")):
        for lbl in wedding.customGroupLabels:
            if "groom" in lbl.lower():
                return lbl
        return "Groom's side"
    if any(k in low for k in ("close family", "hosts", "host family")):
        return "close family"
    if "vip" in low:
        return "VIP"
    if "friend" in low:
        return "Friends"
    if "colleague" in low:
        return "Colleagues"
    return None


def _find_guest_in_text(text: str, guests: List[Guest]) -> Optional[Guest]:
    low = re.sub(r"[^a-z0-9\s]", " ", text.lower())
    best: Optional[Guest] = None
    best_len = 0
    for g in guests:
        g_low = re.sub(r"[^a-z0-9\s]", " ", g.name.lower()).strip()
        if g_low and g_low in low and len(g_low) > best_len:
            best = g
            best_len = len(g_low)
    return best


_MONTHS = {
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3,
    "apr": 4, "april": 4, "may": 5, "jun": 6, "june": 6,
    "jul": 7, "july": 7, "aug": 8, "august": 8, "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10, "nov": 11, "november": 11, "dec": 12, "december": 12,
}


def _extract_date_with_span(text: str) -> Tuple[Optional[str], Optional[Tuple[int, int]]]:
    # 1. YYYY-MM-DD or YYYY/MM/DD
    m = re.search(r"\b(20\d{2})[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])\b", text)
    if m:
        try:
            d = date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
            return d.isoformat(), m.span()
        except ValueError:
            pass
    # 2. DD-MM-YYYY or DD/MM/YYYY
    m = re.search(r"\b(0?[1-9]|[12]\d|3[01])[-/](0?[1-9]|1[0-2])[-/](20\d{2})\b", text)
    if m:
        try:
            d = date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
            return d.isoformat(), m.span()
        except ValueError:
            pass
    # 3. Month DD(, YYYY) or DD Month (YYYY)
    m = re.search(
        r"\b([A-Za-z]{3,9})\s+(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?(?:,?\s*(20\d{2}))?\b",
        text,
        re.I,
    )
    if m and m.group(1).lower() in _MONTHS:
        yr = int(m.group(3) or datetime.now().year)
        try:
            d = date(yr, _MONTHS[m.group(1).lower()], int(m.group(2)))
            return d.isoformat(), m.span()
        except ValueError:
            pass
    m = re.search(
        r"\b(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})(?:,?\s*(20\d{2}))?\b",
        text,
        re.I,
    )
    if m and m.group(2).lower() in _MONTHS:
        yr = int(m.group(3) or datetime.now().year)
        try:
            d = date(yr, _MONTHS[m.group(2).lower()], int(m.group(1)))
            return d.isoformat(), m.span()
        except ValueError:
            pass
    return None, None


def _extract_date(text: str) -> Optional[str]:
    val, _ = _extract_date_with_span(text)
    return val


def _extract_couple_names(text: str, date_span: Optional[Tuple[int, int]]) -> Optional[str]:
    cleaned = text
    if date_span:
        cleaned = (text[: date_span[0]] + " " + text[date_span[1] :]).strip()
    m = re.search(
        r"(?:for|named|called|between|couple(?:\s+names?)?(?:\s+is|\s+are)?)\s+([A-Za-z0-9 &'.-]+)",
        cleaned,
        re.I,
    )
    candidate = m.group(1) if m else cleaned
    # Strip trailing/leading connectors & filler verbs
    candidate = re.sub(
        r"\b(create|add|new|make|start|plan|arrange|setup|set up|a|my|the|wedding|celebration|on|starting|from|dated|please|can you|i want to|help me)\b",
        " ",
        candidate,
        flags=re.I,
    )
    candidate = re.sub(r"\s+", " ", candidate).strip(" .,-:;")
    return candidate if len(candidate) >= 2 else None


_GUIDE_TOPICS: List[Tuple[Tuple[str, ...], str]] = [
    (
        ("upload", "excel", "csv", "spreadsheet", "file", "list mode", "template", "blank file"),
        "How Guest List Upload works in VivahSthan:\n"
        "• Download the blank Excel (.xlsx) or CSV template from the Guests page (3 exact columns: Name, Family name, Who = Adult / Senior citizen / Child).\n"
        "• Upload the filled file — VivahSthan checks every row in memory first (refusing wrong columns, macros, >1,000 rows, or >2 MB) and lists exact row fixes without saving partial data.\n"
        "• After importing, visit 'Who they are' to mark groups (e.g., Bride's side, Friends, VIP) and location preferences (near stage, entrance, or restroom).",
    ),
    (
        ("invite", "invitation", "qr", "whatsapp", "rsvp", "reply", "link"),
        "How QR Invitations & Replies work:\n"
        "• Open Invitation in the sidebar to copy the shareable link or download the QR code for WhatsApp/cards (guests do NOT need an app or account).\n"
        "• Families enter who is attending, which events they'll join, vehicle estimates, and optional warmth/togetherness wishes.\n"
        "• 'Make a new QR code' invalidates older invitation links at once. Private 'keep apart' notes stay visible only to the organizer.",
    ),
    (
        ("couple", "passcode", "share with couple", "/login"),
        "How Couple Access works:\n"
        "• Under Settings, the organizer creates a couple username and one-time passcode (cannot contain @).\n"
        "• Couples sign in via /login and can view event overviews, invitations, parking, and ONLY **published** seating plans — private phone numbers, 'keep apart' rules, and draft layouts stay hidden.",
    ),
    (
        ("start time", "end time", "time slot", "why date", "why ask date", "why time"),
        "Why Events ask for Date, Start Time & End Time:\n"
        "• Orders events chronologically on the overview and public invitation schedule.\n"
        "• Detects **overlapping time slots** when two events share the same physical venue — on overlapping hours, parking demand is combined across both events instead of double-counting the same parking spots.",
    ),
    (
        ("duplicate", "twice", "same person", "merge", "join"),
        "How Duplicate Guest Detection works:\n"
        "• VivahSthan compares normalized names + family names (ignoring case, dots, and extra spaces) across CSV/Excel uploads and manual entries.\n"
        "• Possible matches appear under Duplicates on the Guests page so you can **Join** them (preserving RSVP replies, seat assignments, and rules) or mark them as two different people.",
    ),
    (
        ("winter", "warm", "heater", "comfort", "covered", "indoor", "outdoor", "sheltered"),
        "How Winter Comfort & Zones work:\n"
        "• Tables and seating clusters can be tagged indoor, covered, sheltered, or heated/warm.\n"
        "• Guests marked as preferring warmth (or senior citizens) are prioritized for warm/indoor zones by the OR-Tools solver, and warnings appear if an event uses exposed seating.",
    ),
    (
        ("3d", "2d", "canvas", "drag", "manual", "undo", "version", "snapshot", "restore", "restroom"),
        "How the Venue Editor, 3D Preview & Versions work:\n"
        "• The 2D Seating canvas lets you add/move/rotate tables, stages, entrances, and restrooms, plus tap or drag guests between chairs with instant rule checking.\n"
        "• Switch to the **3D** toggle anytime to inspect the exact same layout coordinates in 3D.\n"
        "• Every optimization and save keeps version snapshots so you can undo or restore earlier arrangements anytime.",
    ),
    (
        ("rule", "seating", "optimizer", "or-tools", "solver", "table", "chair", "rearrange", "wheelchair", "fix it"),
        "How the Seating Planner & Rules work:\n"
        "• Choose a layout template on the Seating page (Two-Block Aisle, Round Tables, Long Banquet, U-Shape, Semi-Circular, Lounge, or Mixed) and adjust chairs/tables/restrooms.\n"
        "• Hard rules (never broken): table capacity, one guest per chair, wheelchair-friendly chairs, 'Never share a table', and 'Own table'.\n"
        "• Soft priorities (optimized by OR-Tools CP-SAT): keeping families together, children with adults, seniors near entrance/restroom/warm tables, hosts near stage, and minimizing moves when rearranging.\n"
        "• Every plan runs 4 steps: Check → Solve → Independent Verification → Save. Use 'Fix it for me' to auto-add missing chairs.",
    ),
    (
        ("parking", "car", "vehicle", "overlap", "bus", "two-wheeler", "valet"),
        "How Parking Planning works:\n"
        "• Each venue stores spaces for cars, two-wheelers, buses, vans, accessible, VIP, valet, and overflow.\n"
        "• On each event's Parking page, VivahSthan combines your manual vehicle estimates with optional family RSVP vehicle replies.\n"
        "• If two events share the same physical venue during overlapping dates/times, parking demand is automatically summed across the overlapping window and warns if capacity is tight.",
    ),
    (
        ("publish", "print", "csv", "export", "final plan"),
        "How Publishing & Printing works:\n"
        "• Open Seating → click 'Publish' when every confirmed guest has a seat and zero hard rules are broken.\n"
        "• Publishing locks a numbered snapshot for the couple and unlocks the printable Final Plan & CSV export (including closest restroom guidance per table).",
    ),
]


def _page_guide(path: Optional[str]) -> Optional[str]:
    p = (path or "").lower().rstrip("/")
    if not p:
        return None
    if p.endswith("/events"):
        return (
            "You are on the **Events & Venues** screen:\n"
            "• Add events (Mehendi, Sangeet, Wedding Ceremony, Reception, or Custom) with Date, Start Time, and End Time.\n"
            "• Add physical venues with dimensions, indoor/outdoor classification, and parking capacities.\n"
            "• Tip: Assign the same venue to two events at different hours to reuse space, or let VivahSthan auto-check parking overlap when times overlap."
        )
    if p.endswith("/guests/about"):
        return (
            "You are on **Who Your Guests Are**:\n"
            "• For each family, choose whether they belong to Close Family, Bride's side, Groom's side, Friends, VIP, or a custom group.\n"
            "• Tick accessibility needs (wheelchair-friendly chair) or comfort wishes (near entrance, stage, or restroom) so the solver respects them automatically."
        )
    if p.endswith("/guests"):
        return (
            "You are on the **Guests** screen:\n"
            "• Download the blank Excel/CSV template (Name, Family name, Who) and upload your list — every row is validated before saving.\n"
            "• Or add individual guests/families manually and review **Duplicates** to merge people listed twice without losing RSVP notes."
        )
    if p.endswith("/invitation"):
        return (
            "You are on the **Invitation & Replies** screen:\n"
            "• Share the QR code or invite link on WhatsApp — families reply with no app install or login needed.\n"
            "• Use **Make a new QR code** anytime to invalidate old links. Private separation requests stay visible only to the organizer."
        )
    if p.endswith("/seating"):
        return (
            "You are on the **Seating Planner** screen:\n"
            "• Choose a layout template (Two-Block Aisle, Round Tables, Long Banquet, U-Shape, Semi-Circular, Lounge, or Mixed) and customize tables, chairs, stages, and restrooms.\n"
            "• Set rules ('Near entrance/stage/restroom', 'Share a table', 'Never share', 'Own table'), click **Make the seating plan** (OR-Tools CP-SAT), inspect/drag seats, and click **Publish** when ready."
        )
    if p.endswith("/parking"):
        return (
            "You are on the **Parking** screen:\n"
            "• Enter manual vehicle counts (cars, two-wheelers, buses) combined with family RSVP transport replies.\n"
            "• VivahSthan warns automatically if total vehicles exceed venue capacity or overlap with another event at the same venue."
        )
    if p.endswith("/plan"):
        return (
            "You are on the **Final Event Plan** screen:\n"
            "• View the table-by-table seating chart, guest lookup, closest restroom guide, and export/print (`plan.csv` or browser Print)."
        )
    if p.endswith("/settings"):
        return (
            "You are on **Settings**:\n"
            "• Update wedding dates, couple names, custom group labels, switch guest mode (QR Invitation vs Uploaded List), or generate a **Couple username & passcode**."
        )
    if "/weddings/" in p:
        return (
            "You are on the **Wedding Home** overview:\n"
            "• Follow the step-by-step checklist from Events & Venue → Guests → Seating Plan → Publish.\n"
            "• Ask me *'What is my next step?'*, *'How many confirmed for Reception?'*, or *'What is the seating plan status?'* anytime."
        )
    if p == "/app":
        return (
            "You are on **My Weddings**:\n"
            "• Click **Add a wedding** (or tell me couple names & date like `Arjun & Meera, 2026-12-27`) to start a new celebration, or click **Open a sample wedding** to explore 400 sample guests immediately."
        )
    return None


def _knowledge_answer(
    text: str,
    wedding: Optional[Wedding],
    user: User,
    lang: str,
    current_path: Optional[str] = None,
) -> Optional[str]:
    low = text.lower()
    is_howto = any(
        k in low
        for k in (
            "walkthrough", "walk through", "walk me through", "tour", "overview", "capabilities",
            "what can you", "what can i", "feature", "features", "describe", "tell me about",
            "how ", "how to", "how does", "how do", "what are the", "what is vivahsthan", "what is this",
            "this page", "this screen", "this option", "here",
            "explain", "guide", "help", "use this", "option", "work", "steps",
            "next step", "what should i do", "what to do", "tutorial", "why ",
            "epdi", "eppadi", "kaise", "kya hai", "எப்படி", "कैसे", "விளக்க", "समझा",
        )
    )
    if any(k in low for k in ("plan status", "seating status", "parking status", "my plan", "our plan")):
        is_howto = False
    if not is_howto and not any(k in low for k in ("hi", "hello", "hey", "vanakkam", "namaste", "வணக்கம்", "नमस्ते")):
        return None

    # Greetings / quick intro
    if re.fullmatch(r"\s*(hi|hello|hey|vanakkam|namaste|namaskar|வணக்கம்|नमस्ते)[!.\s]*", low):
        if lang == "ta":
            return (
                "வணக்கம்! VivahSthan-இல் உங்கள் நிகழ்வுகள், விருந்தினர்கள், இருக்கை திட்டம் (Seating Plan), "
                "மற்றும் பார்க்கிங் விவரங்களை நான் உடனே சரிபார்த்து சொல்லுவேன் — அல்லது புதிய நிகழ்வு/விருந்தினரை உருவாக்க உதவுவேன்."
            )
        if lang == "hi":
            return (
                "नमस्ते! VivahSthan में मैं आपके इवेंट्स, मेहमानों की संख्या, सीटिंग प्लान, "
                "पार्किंग और नियम तुरंत लाइव डेटा से बता सकता हूँ — या नए इवेंट व मेहमान जोड़ने में मदद कर सकता हूँ।"
            )
        return (
            "Hi! Ask me for a full **walkthrough**, how any option works (QR invitations, Excel upload, "
            "seating rules, parking, publishing), your live guest counts/seating status, or ask me to create an event, guest, or wedding."
        )

    # Page-context help ("explain this page", "how to use this option", "what do I do here?")
    if any(k in low for k in ("this page", "this screen", "this option", "use this", "here")):
        pg = _page_guide(current_path)
        if pg:
            return pg

    # Score specific feature topics so queries like "explain duplicate detection" or "walkthrough of parking" hit the best match
    best_score = 0
    best_answer = ""
    for keywords, answer in _GUIDE_TOPICS:
        score = sum(2 if " " in kw else 1 for kw in keywords if kw in low)
        if score > best_score:
            best_score = score
            best_answer = answer
    if best_score > 0:
        return best_answer

    # Full app walkthrough or live wedding next-step progress
    if wedding is not None:
        events = repo.list_events(wedding.weddingId)
        guests = repo.list_guests(wedding.weddingId)
        venues = repo.list_venues(wedding.weddingId)
        layouts = [repo.get_layout(ev.eventId) or wedding_routes.empty_room(ev) for ev in events]
        parties = repo.list_parties(wedding.weddingId)
        rows = [wedding_routes._numbers(ev, guests, l, parties) for ev, l in zip(events, layouts)]
        places = {v.venueId: v for v in venues}
        for row, layout in zip(rows, layouts):
            row["plan"] = wedding_routes.status_of(wedding, row["event"], layout, guests, places.get(row["event"].venueId or ""))
        if user.role == "organizer":
            steps = wedding_routes._steps(wedding, venues, rows, guests)
            pending = [s for s in steps if not s["done"]]
            checklist = "\n".join(f"{'✓' if s['done'] else '•'} {s['title']} — {s['hint']}" for s in steps)
            next_line = f"Next recommended step: **{pending[0]['title']}**." if pending else "All setup steps are complete — your celebration is ready!"
            return (
                f"**VivahSthan Walkthrough for {wedding.name}:**\n\n"
                f"{checklist}\n\n{next_line}\n\n"
                "You can also ask me to explain *QR invitations*, *Excel upload*, *seating rules*, *parking*, or *publishing*."
            )
        return (
            f"Walkthrough for **{wedding.name}** ({len(events)} event(s)):\n"
            "1. **Invitation** — share or inspect family RSVP status.\n"
            "2. **Parking** — check vehicle demand across events.\n"
            "3. **Plan** — view and print the seating plan once published by the organizer."
        )

    weddings = repo.list_weddings(user.username) if user.role == "organizer" else []
    if lang == "ta":
        return (
            f"**VivahSthan முழு வழிகாட்டி (தற்போது {len(weddings)} திருமணம்):**\n"
            "1. திருமணம் உருவாக்கவும் (அல்லது *'Create a sample wedding'* எனக் கேளுங்கள்).\n"
            "2. Events & Venue + Parking இடங்களைச் சேர்க்கவும்.\n"
            "3. QR Invitation அல்லது Excel/CSV மூலம் விருந்தினர்களைச் சேர்க்கவும்.\n"
            "4. Seating layout தேர்வு செய்து OR-Tools மூலம் இருக்கைகளை அமைத்து Publish செய்யவும்."
        )
    if lang == "hi":
        return (
            f"**VivahSthan वॉकथ्रू (अभी {len(weddings)} शादी प्रोजेक्ट):**\n"
            "1. नया वेडिंग प्रोजेक्ट बनाएँ (या कहें: *'Create a sample wedding'*).\n"
            "2. इवेंट्स और वेन्यू व पार्किंग जोड़ें.\n"
            "3. QR इनविटेशन या Excel/CSV फ़ाइल से मेहमानों की सूची जोड़ें.\n"
            "4. सीटिंग लेआउट व नियम चुनें, OR-Tools से सीटें बनाएँ और Publish करें."
        )
    return (
        f"**VivahSthan Walkthrough (you currently have {len(weddings)} wedding(s)):**\n"
        "1. **Create a wedding** — click *Add a wedding*, or tell me couple names & date (or *Create a sample wedding* to explore with 400 guests).\n"
        "2. **Events & Venue** — add Mehendi, Sangeet, Ceremony, Reception, venue dimensions, and parking spaces.\n"
        "3. **Guests** — collect replies with one QR code (no app install) OR upload your 3-column Excel/CSV list.\n"
        "4. **Seating & Rules** — choose a hall layout, set family/senior/separation rules, run OR-Tools optimization, and **Publish** for the couple & printing."
    )


def answer_workspace(
    message: str,
    user: User,
    context: Optional[Dict[str, Any]] = None,
    preferred_language: str = "auto",
    current_path: Optional[str] = None,
) -> Tuple[str, List[str], Optional[AssistantPendingAction]]:
    ctx = context if context is not None else {}
    lang = _detect_lang(message, preferred_language)
    low = message.lower()

    if any(k in low for k in ("sample", "demo", "400")):
        ctx.pop("pendingSlot", None)
        ctx.pop("draftCouple", None)
        _, act = tools.execute_workspace_tool("propose_create_sample_wedding", {}, user)
        return (
            "I prepared a preview to create a ready-to-explore sample wedding with events, venue layout, and 400 guests. Click **Approve & Apply** below to create it.",
            ["propose_create_sample_wedding"],
            act,
        )

    wants_create = bool(
        re.search(
            r"\b(create|add|new|make|start|plan|arrange|setup|set up)\b.*\bwedding\b|\bwedding\b.*\b(create|add|new|make|start)\b",
            low,
        )
        or ctx.get("pendingSlot") == "create_wedding"
    )
    is_pure_howto = any(k in low for k in ("how ", "how to", "how does", "how do", "explain", "what is")) and not _extract_date(message)

    if wants_create and not is_pure_howto:
        dt, span = _extract_date_with_span(message)
        couple = _extract_couple_names(message, span) or ctx.get("draftCouple")
        if couple:
            ctx["draftCouple"] = couple
        if not couple and not dt:
            ctx["pendingSlot"] = "create_wedding"
            return (
                "Sure! Tell me the **couple or family names** and **wedding start date** — for example: `Arjun & Meera, 2026-12-27` (or `Arjun & Meera, Dec 27`).",
                [],
                None,
            )
        if not couple:
            ctx["pendingSlot"] = "create_wedding"
            ctx["draftDate"] = dt
            return (
                f"Got the date (**{dt}**). Now tell me the **couple or family names** (for example: `Arjun & Meera`).",
                [],
                None,
            )
        dt = dt or ctx.get("draftDate")
        if not dt:
            ctx["pendingSlot"] = "create_wedding"
            return (
                f"Got **{couple}**! What is the **wedding start date** (for example `2026-12-27` or `Dec 27`)?",
                [],
                None,
            )
        ctx.pop("pendingSlot", None)
        ctx.pop("draftCouple", None)
        ctx.pop("draftDate", None)
        _, act = tools.execute_workspace_tool(
            "propose_create_wedding",
            {"couple_names": couple, "start_date": dt},
            user,
        )
        return (
            f"Ready to create **{couple} wedding** starting **{dt}**. Click **Approve & Apply** below to create and open it.",
            ["propose_create_wedding"],
            act,
        )

    know = _knowledge_answer(message, None, user, lang, current_path)
    if know:
        return know, [], None

    data, _ = tools.execute_workspace_tool("list_my_weddings", {}, user)
    weddings = data["weddings"]
    if not weddings:
        return (
            "You don't have any weddings yet. Click **Add a wedding**, **Open a sample wedding**, or reply with couple names and a date like `Arjun & Meera, 2026-12-27` to create one right here.",
            ["list_my_weddings"],
            None,
        )
    lines = "\n".join(f"• **{w['name']}** ({w['startDate']} to {w['endDate']})" for w in weddings)
    return (
        f"You have {len(weddings)} celebration(s):\n{lines}\n\nOpen one to ask about guests, events, seating, or parking.",
        ["list_my_weddings"],
        None,
    )


def answer_wedding(
    message: str,
    wedding: Wedding,
    user: User,
    context: Dict[str, Any],
    preferred_language: str = "auto",
    current_path: Optional[str] = None,
) -> Tuple[str, List[str], Optional[AssistantPendingAction]]:
    lang = _detect_lang(message, preferred_language)
    low = message.lower()
    events = repo.list_events(wedding.weddingId)
    guests = repo.list_guests(wedding.weddingId)
    ev_match = _find_event_in_text(message, events)
    group_match = _find_group_in_text(message, wedding)
    guest_match = _find_guest_in_text(message, guests)

    # 1. Creation / Seating Rule Actions (require preview + approval)
    if user.role == "organizer":
        if any(k in low for k in ("create event", "add event", "new event")) or (
            any(k in low for k in ("create", "add")) and any(e in low for e in ("sangeet", "mehendi", "haldi", "reception", "ceremony", "baraat", "dinner"))
        ):
            ev_name = None
            for cand in ("Reception", "Sangeet", "Mehendi", "Haldi", "Wedding Ceremony", "Baraat", "Engagement", "Family Dinner"):
                if cand.lower() in low:
                    ev_name = cand
                    break
            if not ev_name:
                m = re.search(r"event\s+(?:called|named)?\s*([A-Za-z0-9 &'-]+?)(?:\s+on\b|$)", message, re.I)
                ev_name = m.group(1).strip() if m else None
            ev_date = _extract_date(message) or wedding.startDate
            if not ev_name:
                return ("Please tell me the event name and date (YYYY-MM-DD), e.g., *Create event Sangeet on 2026-12-27*.", [], None)
            _, act = tools.execute_tool(
                "propose_create_event",
                {"name": ev_name, "date": ev_date},
                wedding,
                user,
                context,
            )
            return (f"Preview ready to add **{ev_name}** on {ev_date}. Click **Approve & Apply** below.", ["propose_create_event"], act)

        if any(k in low for k in ("create venue", "add venue", "new venue")):
            m = re.search(r"venue\s+(?:called|named)?\s*([A-Za-z0-9 &'-]+)", message, re.I)
            v_name = m.group(1).strip() if m else ""
            if not v_name:
                return ("Please include the venue name, e.g., *Create venue Lotus Banquet Hall*.", [], None)
            _, act = tools.execute_tool("propose_create_venue", {"name": v_name}, wedding, user, context)
            return (f"Preview ready to add venue **{v_name}**. Click **Approve & Apply** below.", ["propose_create_venue"], act)

        if any(k in low for k in ("add guest", "create guest", "new guest")):
            m = re.search(r"guest\s+(?:named|called)?\s*([A-Za-z .'-]+?)(?:\s+(?:from|in|under|family)\b|$)", message, re.I)
            g_name = m.group(1).strip() if m else ""
            if not g_name:
                return ("Tell me the guest's name, e.g., *Add guest Priya Sharma*.", [], None)
            _, act = tools.execute_tool("propose_add_guest", {"name": g_name}, wedding, user, context)
            return (f"Preview ready to add guest **{g_name}**. Click **Approve & Apply** below.", ["propose_add_guest"], act)

        if any(k in low for k in ("delete guest", "remove guest")) and guest_match:
            _, act = tools.execute_tool("propose_delete_guest", {"guest_name_or_id": guest_match.guestId}, wedding, user, context)
            return (f"Confirm removal of **{guest_match.name}** using the high-risk preview card below.", ["propose_delete_guest"], act)

        if any(k in low for k in ("arrange", "optimize", "optimise", "generate seat", "make seating", "make the plan", "rearrange", "keep elderly")):
            keep_elderly = any(k in low for k in ("elderly", "senior", "grandparent")) and any(k in low for k in ("entrance", "near", "short"))
            fam_together = any(k in low for k in ("family together", "don't separate", "do not separate"))
            hosts_stage = any(k in low for k in ("stage", "front", "close family"))
            res, act = tools.execute_tool(
                "propose_seating_plan",
                {
                    "event_name_or_id": ev_match,
                    "instruction_summary": message.strip(),
                    "preserve_existing": True,
                    "keep_elderly_near_entrance": keep_elderly,
                    "prioritize_family_together": fam_together,
                    "hosts_near_stage": hosts_stage,
                },
                wedding,
                user,
                context,
            )
            if res.get("needsClarification"):
                avail = ", ".join(res.get("availableEvents") or [])
                return (f"Which event should I arrange seating for? Available events: {avail}.", ["propose_seating_plan"], None)
            return ("I prepared a seating optimization preview based on your request. Review the warnings/impact and click **Approve & Apply** below.", ["propose_seating_plan"], act)

    # 2. How-to / Context Help Questions (prioritized when user asks "how", "what is", "next step")
    know = _knowledge_answer(message, wedding, user, lang, current_path)
    if know:
        return know, [], None

    # 3. Live Wedding Data Queries
    if guest_match and any(k in low for k in ("why", "reason", "where is", "seat", "table")):
        if user.role == "organizer":
            res, _ = tools.execute_tool(
                "explain_guest_seat",
                {"guest_name_or_id": guest_match.guestId, "event_name_or_id": ev_match},
                wedding,
                user,
                context,
            )
            if not res.get("needsClarification"):
                reasons_list = res.get("reasons") or []
                why_text = "; ".join(reasons_list) if reasons_list else "Assigned cleanly within venue rules."
                table = res.get("tableLabel") or "Unassigned"
                seat = res.get("seatLabel") or "-"
                return (f"**{guest_match.name}** — Table: **{table}** (Seat {seat}). {why_text}", ["explain_guest_seat"], None)

    if guest_match and any(k in low for k in ("family", "relative", "relationship", "companion")):
        res, _ = tools.execute_tool("get_family_relationships", {"query": guest_match.name}, wedding, user, context)
        members = res.get("familyMembers") or []
        lines = "\n".join(
            f"• {m['name']} ({m['ageCategory']}{', ' + m['relationship'] if m['relationship'] else ''})"
            for m in members
        )
        return (f"Family group for **{guest_match.name}** ({len(members)} member(s)):\n{lines}", ["get_family_relationships"], None)

    if any(k in low for k in ("duplicate", "twice", "same person")) and user.role == "organizer":
        res, _ = tools.execute_tool("find_duplicate_guests", {}, wedding, user, context)
        n = res["duplicateCount"]
        if n == 0:
            return ("No duplicate guests were detected in your list.", ["find_duplicate_guests"], None)
        pairs = "\n".join(
            f"• {p['keep']['name']} ({p['keep']['family'] or '-'}) ↔ {p['duplicate']['name']}"
            for p in res["pairs"][:8]
        )
        return (f"Found **{n}** possible duplicate pair(s):\n{pairs}\n\nYou can merge or mark them as different people on the Guests page.", ["find_duplicate_guests"], None)

    if any(k in low for k in ("parking", "car", "vehicle", "bus", "two-wheeler", "bike")):
        res, _ = tools.execute_tool("get_parking_summary", {"event_name_or_id": ev_match}, wedding, user, context)
        if res.get("needsClarification"):
            return (f"Which event's parking would you like to check? ({', '.join(res.get('availableEvents') or [])})", ["get_parking_summary"], None)
        rem = res.get("remainingSpaces") or {}
        comb = res.get("combinedDemand") or {}
        warns = [w["message"] for w in (res.get("warnings") or [])]
        msg = (
            f"Parking summary ({res.get('venueName') or 'No venue linked'}):\n"
            f"• Combined demand: {comb.get('cars', 0)} cars, {comb.get('twoWheelers', 0)} 2-wheelers, {comb.get('buses', 0)} buses\n"
            f"• Remaining spaces: {rem.get('car', 0)} cars, {rem.get('twoWheeler', 0)} 2-wheelers"
        )
        if warns:
            msg += "\n• Warnings: " + " ".join(warns)
        return (msg, ["get_parking_summary"], None)

    # Plan / Seating summary questions
    if any(k in low for k in ("seating", "seat", "table", "chair", "plan", "unassigned", "publish", "warning", "change")):
        res, _ = tools.execute_tool("get_seating_summary", {"event_name_or_id": ev_match}, wedding, user, context)
        if res.get("needsClarification"):
            return (f"Which event's plan should I check? ({', '.join(res.get('availableEvents') or [])})", ["get_seating_summary"], None)
        if user.role != "organizer" and not res.get("published"):
            return (f"The seating plan for **{res['event']}** has not been published by the organizer yet.", ["get_seating_summary"], None)
        if user.role != "organizer":
            return (f"**{res['event']}** (Published): {res.get('seated', 0)} guest(s) seated across {len(res.get('tables', []))} table(s).", ["get_seating_summary"], None)
        problems = res.get("problems") or []
        warnings = res.get("warnings") or []
        lines = [
            f"Seating plan for **{res['event']}** (status: `{res['status']}`):",
            f"• Seated: **{res['seatedCount']} / {res['guestsToSeat']}** guests needing seats ({res['totalChairs']} total chairs in room)",
            f"• Unassigned: **{res['unassignedCount']}** · Publish ready: **{'Yes' if res['canPublish'] else 'No'}**",
        ]
        if res.get("changeCount"):
            lines.append(f"• Guest updates needing attention: {res['changeCount']}")
        if problems:
            lines.append("• Blockers: " + " ".join(problems))
        if warnings:
            lines.append("• Warnings: " + " ".join(warnings))
        return ("\n".join(lines), ["get_seating_summary"], None)

    # Confirmed / Attendance / Group count queries (with English, Tamil & Hindi replies!)
    if any(
        k in low
        for k in (
            "how many", "count", "confirm", "confirmed", "declined", "waiting", "pending", "rsvp", "attendance", "coming",
            "bride", "groom", "vip", "friends", "elderly", "senior", "child", "children",
            "எத்தனை", "எவ்வளவு", "कितने", "ethanai", "ethana", "kitne",
        )
    ) or group_match:
        res, _ = tools.execute_tool(
            "get_event_guest_summary",
            {"event_name_or_id": ev_match, "group_filter": group_match},
            wedding,
            user,
            context,
        )
        if res.get("needsClarification"):
            avail = ", ".join(res.get("availableEvents") or [])
            if lang == "ta":
                return (f"எந்த நிகழ்வைப் பற்றி கேட்கிறீர்கள்? ({avail})", ["get_event_guest_summary"], None)
            if lang == "hi":
                return (f"आप किस इवेंट के बारे में पूछ रहे हैं? ({avail})", ["get_event_guest_summary"], None)
            return (f"Which event should I check? Available events: {avail}.", ["get_event_guest_summary"], None)

        ev_name = res["event"]["name"]
        conf = res["confirmed"]
        wait = res["awaitingReply"]
        dec = res["declined"]
        grp = res.get("groupFilter")
        scope_label = f"{ev_name} ({grp})" if grp else ev_name
        ages = res["confirmedAges"]
        if lang == "ta":
            return (
                f"**{scope_label}** — உறுதி செய்தவர்கள் (Confirmed): **{conf}** பேர் "
                f"(பெரியவர்கள் {ages['adult']}, மூத்தவர்கள் {ages['elderly']}, குழந்தைகள் {ages['child']}). "
                f"பதில் எதிர்பார்ப்பவர்கள்: {wait}, வராதவர்கள்: {dec}.",
                ["get_event_guest_summary"],
                None,
            )
        if lang == "hi":
            return (
                f"**{scope_label}** — कन्फर्म मेहमान: **{conf}** "
                f"(वयस्क {ages['adult']}, वरिष्ठ {ages['elderly']}, बच्चे {ages['child']}). "
                f"प्रतीक्षित: {wait}, मना किया: {dec}.",
                ["get_event_guest_summary"],
                None,
            )
        return (
            f"**{scope_label}**: **{conf}** confirmed (Adults: {ages['adult']}, Seniors: {ages['elderly']}, Children: {ages['child']}), "
            f"{wait} awaiting reply, {dec} declined. Chairs in room: {res['totalChairsInRoom']}.",
            ["get_event_guest_summary"],
            None,
        )

    # Guest search fallback
    if guest_match or any(k in low for k in ("guest", "search", "find", "who")):
        q = guest_match.name if guest_match else re.sub(r"\b(search|find|guest|guests|show|list|who|is)\b", "", message, flags=re.I).strip()
        res, _ = tools.execute_tool("search_guests", {"query": q}, wedding, user, context)
        found_list = res["guests"]
        if not found_list:
            return (f"No guests matched '{q or message.strip()}' in {wedding.name}.", ["search_guests"], None)
        lines = "\n".join(f"• **{g['name']}** ({g['family'] or g['category']}, {g['ageCategory']})" for g in found_list[:10])
        return (f"Found {res['count']} matching guest(s):\n{lines}", ["search_guests"], None)

    # Event listing fallback
    if any(k in low for k in ("event", "schedule", "date", "time", "when")):
        res, _ = tools.execute_tool("get_events", {}, wedding, user, context)
        evs = res["events"]
        if not evs:
            return (f"**{wedding.name}** has no events yet. Ask me to create one (e.g., *Create event Reception on {wedding.startDate}*).", ["get_events"], None)
        lines = "\n".join(f"• **{e['name']}** — {e['date']} ({e['startTime']}–{e['endTime']}, status: `{e['status']}`)" for e in evs)
        return (f"Events in **{wedding.name}**:\n{lines}", ["get_events"], None)

    # Helpful contextual summary fallback
    ev_summary = ", ".join(e.name for e in events) or "none yet"
    return (
        f"I checked **{wedding.name}** ({len(events)} event(s): {ev_summary}; {len(guests)} guest(s) on your list). "
        "You can ask me:\n"
        "• *How does seating / QR invitation / Excel upload / parking work?*\n"
        "• *What should I do next?*\n"
        "• *How many confirmed for Reception?* (or ask in Tamil / Hindi)\n"
        "• *What is the seating plan status?* / *Find duplicate guests*\n"
        "• *Create event Sangeet on 2026-12-28* / *Keep elderly guests near the entrance*",
        [],
        None,
    )
