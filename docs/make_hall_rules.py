"""Writes docs/hall-seating-rules.pdf.  Run:  python docs/make_hall_rules.py   (needs: pip install reportlab)

The rules are applied by backend/app/solver (places.py measures the hall, problem.py holds the strengths,
reasons.py explains each seat). If a rule changes there, change it here and run this again.
"""
from pathlib import Path

from reportlab.lib.colors import HexColor, white
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import Flowable, KeepTogether, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

GREEN, GOLD, INK, SOFT, LINE = map(HexColor, ("#193B2D", "#9F7B38", "#10291F", "#4D5A52", "#DFD9C9"))
CREAM, NEAR, FRONT, BUSY = map(HexColor, ("#FBF8F1", "#CFE0D0", "#F1DDAE", "#E9B9AE"))
body = ParagraphStyle("body", fontName="Helvetica", fontSize=10.2, leading=14.6, textColor=INK, spaceAfter=6)
cell = ParagraphStyle("cell", parent=body, fontSize=9.4, leading=12.6, spaceAfter=0)
bold = ParagraphStyle("bold", parent=cell, fontName="Helvetica-Bold")
head = ParagraphStyle("head", parent=bold, textColor=white)
num = ParagraphStyle("num", parent=bold, textColor=GOLD, alignment=TA_CENTER, fontSize=11)
h1 = ParagraphStyle("h1", fontName="Times-Bold", fontSize=26, leading=30, textColor=GREEN, spaceAfter=4)
h2 = ParagraphStyle("h2", fontName="Times-Bold", fontSize=16.5, leading=20, textColor=GREEN, spaceBefore=12, spaceAfter=5)
note = ParagraphStyle("note", parent=body, textColor=SOFT)
WIDTH = A4[0] - 40.3 * mm


class Hall(Flowable):
    """A small hall seen from above, showing the areas the rules talk about."""
    def wrap(self, *_):
        self.width, self.height = WIDTH, 80 * mm
        return self.width, self.height

    def draw(self):
        c, w, h = self.canv, 112 * mm, self.height
        c.setFillColor(CREAM); c.setStrokeColor(LINE); c.roundRect(0, 0, w, h, 6, fill=1)
        c.setFillColor(HexColor("#EAD9B5")); c.setStrokeColor(GOLD); c.roundRect(w / 2 - 22 * mm, h - 13 * mm, 44 * mm, 9 * mm, 3, fill=1)
        c.setFillColor(BUSY); c.setStrokeColor(BUSY); c.ellipse(w / 2 - 19 * mm, -1 * mm, w / 2 + 19 * mm, 17 * mm, fill=1, stroke=0)
        c.setFillColor(GREEN); c.rect(w / 2 - 11 * mm, 0, 22 * mm, 4.5 * mm, fill=1, stroke=0)
        c.setFont("Helvetica-Bold", 8.5); c.setFillColor(INK); c.drawCentredString(w / 2, h - 10 * mm, "Stage and couple")
        c.setFillColor(white); c.drawCentredString(w / 2, 1.5 * mm, "Entrance")
        for row in range(3):
            for col in range(5):
                x, y = (13 + col * 21.5) * mm, h - (25 + row * 16.5) * mm
                c.setFillColor({0: FRONT, 1: white, 2: NEAR}[row]); c.setStrokeColor(GOLD); c.circle(x, y, 5.6 * mm, fill=1)
                c.setFillColor(INK); c.setFont("Helvetica", 7.6); c.drawCentredString(x, y - 1, f"Table {row * 5 + col + 1}")
        x = w + 7 * mm
        for i, (color, title, text) in enumerate((
            (FRONT, "Near the stage", "Close family and VIP guests"),
            (white, "Middle of the hall", "Everyone without a special need"),
            (NEAR, "Near the entrance", "Wheelchair users, then seniors"),
            (BUSY, "Busy spot", "Not for seniors or children"),
        )):
            y = h - (12 + i * 17) * mm
            c.setFillColor(color); c.setStrokeColor(GOLD); c.circle(x + 3 * mm, y, 3 * mm, fill=1)
            c.setFillColor(INK); c.setFont("Helvetica-Bold", 9.2); c.drawString(x + 9 * mm, y + 0.6 * mm, title)
            c.setFillColor(SOFT); c.setFont("Helvetica", 8.4); c.drawString(x + 9 * mm, y - 3.4 * mm, text)


def rules(rows, columns, widths):
    data = [[Paragraph(t, head) for t in columns]] + [[Paragraph(str(r[0]), num), Paragraph(r[1], bold)] + [Paragraph(t, cell) for t in r[2:]] for r in rows]
    table = Table(data, colWidths=[w * mm for w in widths], repeatRows=1)
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), GREEN), ("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEBELOW", (0, 1), (-1, -1), 0.6, LINE),
        ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 6), ("ROWBACKGROUNDS", (0, 1), (-1, -1), [white, CREAM]),
    ]))
    return table


def bullets(items):
    return [Paragraph(f"&bull;&nbsp;&nbsp;{t}", ParagraphStyle("b", parent=body, leftIndent=12, firstLineIndent=-12, spaceAfter=3.5)) for t in items]


MUST = [
    (1, "One chair each", "Every guest who is coming gets exactly one chair. Guests who said no get none."),
    (2, "Wheelchair-friendly chair", "A guest who uses a wheelchair or cannot manage steps only gets a chair marked as wheelchair-friendly."),
    (3, "Keep apart", "Two people who must not share a table are never at the same table."),
    (4, "Reserved chairs", "A chair you reserve for someone is theirs until they say they are not coming."),
    (5, "No crowding", "A table never gets more people than it has chairs."),
]
SHOULD = [
    (6, "Wheelchair users near the entrance", "They sit in the third of the tables closest to the entrance.", "They should not have to cross the hall, and can leave quickly in an emergency."),
    (7, "A helper beside them", "An adult from the family sits at the same table, in the next chair if possible.", "Someone can help with food, the restroom and the way out."),
    (8, "Children with an adult", "Every child sits at a table with an adult from the family, in the next chair if possible.", "Small children need someone within reach."),
    (9, "Do not move people again", "Guests who already have a seat keep it when you update the plan.", "A late guest should not upset everyone else."),
    (10, "Families together", "A family shares one table. A family bigger than a table uses as few tables as possible.", "People come to celebrate together."),
    (11, "A restroom close by", "Wheelchair users, and guests you mark, sit near a restroom. For a wheelchair, only a wheelchair-friendly restroom counts. If the entrance and the restroom are far apart, the entrance comes first.", "It can be reached quickly and with dignity."),
    (12, "Friends together", "Guests who asked to sit with each other share a table.", "Good company matters to people who come alone."),
    (13, "Seniors near the entrance or the stage", "Whichever is closer: a short walk in, or a place close to the couple.", "Less walking, or a good view and an easy way to bless the couple."),
    (14, "Close family near the stage", "The couple's close family, and VIP guests, sit at the front.", "The hosts are called to the stage often and should be easy to find."),
    (15, "Seniors away from the rush", "Not in the chairs beside the entrance, the exit, a restroom door or the food counter.", "People push past there, and trays and queues make it tiring."),
    (16, "Warm seats", "Seniors, and guests who ask, sit indoors, under cover or near a heater.", "Winter evenings are cold on an open lawn."),
    (17, "Children away from danger", "Not in the chairs beside a door, the food counter or a heater.", "Children can run out, get burned or be knocked over."),
    (18, "Even tables", "Guests are spread out, not packed into a few full tables.", "Comfortable tables, with room for a late guest."),
]
OWN = [
    (19, "Never share a table", "Two groups or families are never at the same table.", "Always"),
    ("", "A table to themselves", "Only the group or family you choose sits at that table. Chairs they do not need stay empty.", "Always"),
    ("", "Share a table", "Two families sit at one table, if it has enough chairs for both.", "If possible"),
    ("", "Near a place", "A group or family sits near the stage, the entrance or a restroom.", "If possible"),
    ("", "One guest near a place", "You can also mark a single guest for the entrance or the stage. Their family comes along.", "If possible"),
]

story = [
    Paragraph("Hall seating rules", h1),
    Paragraph("How VivahSthan decides who sits where, and why. The app follows these rules when it makes a plan, and uses the same rules to explain each seat.", body),
    Paragraph("The hall, area by area", h2), Hall(), Spacer(1, 5),
    *bullets([
        "<b>Near the entrance:</b> the third of the tables closest to the entrance. <b>Near the stage:</b> the third closest to the stage or mandap.",
        "<b>Busy spot:</b> a chair within about one table's width of the entrance, the exit, a restroom door or the food counter. A table can be near the entrance without every chair being a busy spot, so a senior gets a short walk and still sits on the calm side.",
    ]),
    Paragraph("Rules that are never broken", h2),
    Paragraph("If these cannot all be met, the app makes no plan. It tells you what is missing, for example “You need 6 more chairs”.", body),
    rules(MUST, ("", "Rule", "What it means"), (10, 46, 113.7)),
    PageBreak(),
    Paragraph("Rules that are followed as far as possible", h2),
    Paragraph("Strongest first. When two rules disagree, the app gives more weight to the one higher in this list.", body),
    rules(SHOULD, ("", "Rule", "What the app does", "Why"), (10, 41, 62, 56.7)),
    Spacer(1, 5), Paragraph("You can make rules 9, 10, 13 to 16 stronger or weaker under “Your seating rules” on the Seating page.", note),
    KeepTogether([
        Paragraph("Your own rules", h2),
        Paragraph("You can add these for each event, on top of the rules above.", body),
        rules(OWN, ("", "Rule", "What the app does", "How firm"), (10, 46, 88, 25.7)),
    ]),
    KeepTogether([
        Paragraph("When two rules disagree", h2),
        *bullets([
            "<b>A grandmother in a wheelchair who is close family.</b> The entrance comes before the stage. If you want her at the front, mark a chair there as wheelchair-friendly and reserve it for her.",
            "<b>A senior from an ordinary family.</b> The whole family sits where it suits the senior. The app does not split the family to find the senior a slightly better chair.",
            "<b>A late guest.</b> The app looks for a free chair first and leaves seated guests where they are, even if a full reshuffle would score better. Choose “Start again from an empty room” to let it rethink everything.",
        ]),
    ]),
    KeepTogether([
        Paragraph("What the app needs from you", h2),
        *bullets([
            "<b>Age</b> (adult, senior or child) and <b>wheelchair</b> for each guest. Families fill this in when they reply, or you do after uploading your list.",
            "<b>Close family of the couple.</b> Mark one person and it counts for their whole family. Only the organizer can set this.",
            "<b>The entrance, stage, food counter and restrooms</b> in their real places in the room. The rules measure from them.",
            "<b>People to keep apart,</b> and any chairs to reserve.",
        ]),
    ]),
    KeepTogether([
        Paragraph("Please check these yourself", h2),
        Paragraph("The app cannot see them:", body),
        *bullets([
            "Exits and the walkway are clear, and wide enough for a wheelchair.",
            "Loudspeakers are not right beside seniors or babies.",
            "A restroom you mark as wheelchair-friendly really is: a wide door, no steps, rails to hold, and room to turn.",
            "There are no steps or loose carpets on the way to the wheelchair-friendly chairs.",
        ]),
    ]),
]


def footer(c, doc):
    c.setFont("Helvetica", 8.5); c.setFillColor(SOFT)
    c.drawString(18 * mm, 10 * mm, "VivahSthan, hall seating rules"); c.drawRightString(A4[0] - 18 * mm, 10 * mm, f"Page {doc.page}")


out = Path(__file__).with_name("hall-seating-rules.pdf")
SimpleDocTemplate(str(out), pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm, bottomMargin=18 * mm,
                  title="Hall seating rules", author="VivahSthan").build(story, onFirstPage=footer, onLaterPages=footer)
print("wrote", out)
