"""The guest list as a spreadsheet: one fixed format, checked strictly.

A file is accepted only when every row is right. Half a list is worse than none, because nobody notices who is missing.
"""
from __future__ import annotations

import csv
import io
import unicodedata
import zipfile
from collections import Counter
from typing import Any, Dict, Iterable, List, Optional, Tuple

from .models import Guest
from .same import Known, plain

COLUMNS = ["Name", "Family name", "Who"]
WHO = {"adult": "adult", "senior citizen": "elderly", "senior": "elderly", "child": "child"}
MAX_BYTES, MAX_PEOPLE, MAX_LINES = 2_000_000, 1000, 20_000
MAX_UNPACKED = 40_000_000  # a small zip can hold a huge file
SHOWN = 25  # mistakes listed at once
EXAMPLES = [("Meera", "Iyer", "Senior citizen"), ("Arjun", "Iyer", "Adult"), ("Diya", "Iyer", "Child"), ("Karthik", "Nair", "Adult")]


class WrongFile(Exception):
    """The file cannot be used at all. The message says why and what to do."""


# ── The empty file to fill in ─────────────────────────────────────────────────
def blank_csv() -> bytes:
    return ("\ufeff" + ",".join(COLUMNS) + "\r\n").encode()


def blank_xlsx() -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill
    from openpyxl.worksheet.datavalidation import DataValidation

    book = Workbook()
    sheet = book.active
    sheet.title = "Guests"
    help_ = book.create_sheet("How to fill")
    for page, rows in ((sheet, [COLUMNS]), (help_, [COLUMNS, *EXAMPLES])):
        for row in rows:
            page.append(row)
        for cell in page[1]:
            cell.font, cell.fill = Font(bold=True, color="FFFFFF"), PatternFill("solid", fgColor="193B2D")
        for column, width in zip("ABC", (30, 30, 18)):
            page.column_dimensions[column].width = width
        page.freeze_panes = "A2"
    for line in (
        [], ["Fill in the first sheet, “Guests”. One person in each row."],
        ["Family name: the same for everyone in one household, and different for each household."],
        ["If two households share a name, write for example “Iyer Madurai” and “Iyer Chennai”."],
        ["Who: Adult, Senior citizen or Child. Choose it from the list in the cell."],
        ["Do not rename, move or add columns."],
    ):
        help_.append(line)
    choice = DataValidation(type="list", formula1='"Adult,Senior citizen,Child"', allow_blank=True, showErrorMessage=True)
    choice.errorTitle, choice.error = "Who is this?", "Please choose Adult, Senior citizen or Child."
    sheet.add_data_validation(choice)
    choice.add(f"C2:C{MAX_PEOPLE + 1}")
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


# ── Reading a filled-in file ──────────────────────────────────────────────────
def _cell(value: Any) -> str:
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return " ".join(str(value if value is not None else "").split())


def _from_excel(raw: bytes) -> Iterable[Tuple[int, List[str]]]:
    import defusedxml  # noqa: F401  (openpyxl uses it when present, so a hostile file cannot expand its XML)
    from openpyxl import load_workbook

    broken = WrongFile("This Excel file cannot be opened. Please save it again in Excel and try once more.")
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            names, size = z.namelist(), sum(i.file_size for i in z.infolist())
    except zipfile.BadZipFile:
        raise broken from None
    if any("vbaproject" in n.lower() for n in names):
        raise WrongFile("This file contains macros. Please save it as an ordinary Excel workbook (.xlsx).")
    if size > MAX_UNPACKED or len(names) > 500:
        raise WrongFile("This file is too large. Please use our empty file and fill in only the guests.")
    try:
        book = load_workbook(io.BytesIO(raw), read_only=True, data_only=True, keep_links=False)
        sheet = book["Guests"] if "Guests" in book.sheetnames else book.worksheets[0]
        sheet.reset_dimensions()  # some programs store a wrong size, which would hide rows
        for line, row in enumerate(sheet.iter_rows(values_only=True, max_row=MAX_LINES), start=1):
            yield line, [_cell(v) for v in row]
        book.close()
    except WrongFile:
        raise
    except Exception:
        raise broken from None


def _from_csv(raw: bytes) -> Iterable[Tuple[int, List[str]]]:
    if b"\0" in raw[:400] and not raw.startswith((b"\xff\xfe", b"\xfe\xff")):
        raise WrongFile("This is not an Excel or CSV file.")
    for encoding in ("utf-16",) if raw.startswith((b"\xff\xfe", b"\xfe\xff")) else ("utf-8-sig", "cp1252"):
        try:
            text = raw.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:
        raise WrongFile("This file cannot be read. Please save it as an Excel workbook (.xlsx).")
    heading = text.split("\n", 1)[0]
    reader = csv.reader(io.StringIO(text), delimiter=max(",;\t", key=heading.count))  # some countries separate with ; instead
    try:
        for row in reader:
            if reader.line_num > MAX_LINES:
                return
            yield reader.line_num, [_cell(v) for v in row]
    except csv.Error:
        raise WrongFile("This file cannot be read. Please save it as an Excel workbook (.xlsx).") from None


def read(raw: bytes, guests: List[Guest]) -> Dict[str, Any]:
    """Everything the organizer should see before the list is added. Nothing is saved here."""
    if not raw:
        raise WrongFile("This file is empty.")
    if len(raw) > MAX_BYTES:
        raise WrongFile("This file is too large. Please use our empty file and fill in only the guests.")
    if raw.startswith(b"\xd0\xcf\x11\xe0"):
        raise WrongFile("This is an old or password-protected Excel file. Please save it as an ordinary Excel workbook (.xlsx) without a password.")
    lines = iter(_from_excel(raw) if raw.startswith(b"PK") else _from_csv(raw))
    _check_heading(next(lines, (1, []))[1])

    rows: List[Dict[str, Any]] = []
    errors: List[str] = []
    seen: Dict[Tuple[str, str], int] = {}
    for line, cells in lines:
        if not any(cells):
            continue
        if len(rows) + len(errors) >= MAX_PEOPLE:
            raise WrongFile(f"A file can hold at most {MAX_PEOPLE:,} guests. Please split it into two files.")
        name, family, who = (cells + ["", "", ""])[:3]
        mistake = _mistake(name, family, who, extra=any(cells[3:]))
        key = (plain(name), plain(family))
        if not mistake and key in seen:
            mistake = f"{name}{f' ({family})' if family else ''} is already in row {seen[key]}. If they are two people, add something to tell them apart, such as “{name} senior”."
        if mistake:
            errors.append(f"Row {line}: {mistake}")
            continue
        seen[key] = line
        rows.append({"row": line, "name": name, "familyGroupName": family or None, "ageCategory": WHO[plain(who)]})
    if not rows and not errors:
        raise WrongFile("There are no guests in this file yet. Write one person in each row, below the headings.")

    known = Known(guests)
    for r in rows:
        match = known.find(r["name"], r["familyGroupName"])
        r["match"] = {"guestId": match.guestId, "name": match.name, "familyGroupName": match.familyGroupName} if match else None
    return {"rows": rows, "errors": errors[:SHOWN], "errorCount": len(errors), "notes": [] if errors else _notes(rows)}


def _check_heading(cells: List[str]) -> None:
    while cells and not cells[-1]:
        cells = cells[:-1]
    if [plain(c) for c in cells] == [plain(c) for c in COLUMNS]:
        return
    found = ", ".join(c[:40] for c in cells[:8] if c)
    raise WrongFile(
        f"This file is not in our format. The first row must be exactly: {', '.join(COLUMNS)}. "
        + (f"Yours has: {found}. " if found else "Yours is empty. ") + "Please copy your guests into our empty file."
    )


def _mistake(name: str, family: str, who: str, extra: bool) -> Optional[str]:
    if not name:
        return "the name is missing."
    if "\ufffd" in name + family or "?" in name + family:
        return "some letters were lost when the file was saved. Please save it as an Excel workbook (.xlsx)."
    if not any(unicodedata.category(c)[0] == "L" for c in name):
        return f"“{name[:40]}” is not a name."
    if len(name) > 120 or len(family) > 120:
        return "the name is too long."
    if not who:
        return f"please say who {name} is: Adult, Senior citizen or Child."
    if plain(who) not in WHO:
        return f"“{who[:40]}” is not one of our choices. Please write Adult, Senior citizen or Child."
    if WHO[plain(who)] == "child" and not family:
        return f"{name} is a child, so we need the family name to seat them with an adult."
    if extra:
        return "there is something to the right of the three columns. Please remove it."
    return None


def _notes(rows: List[Dict[str, Any]]) -> List[str]:
    """Not wrong, but worth a look before it is added."""
    out = []
    alone = sum(not r["familyGroupName"] for r in rows)
    if alone:
        out.append(f"{alone} {'person has' if alone == 1 else 'people have'} no family name, so we treat them as coming on their own.")
    sizes = Counter(plain(r["familyGroupName"]) for r in rows if r["familyGroupName"])
    names = {plain(r["familyGroupName"]): r["familyGroupName"] for r in rows if r["familyGroupName"]}
    for key, n in sizes.most_common(3):
        if n > 12:
            out.append(f"{names[key]} has {n} people. We seat a family together, so if these are several households, give each its own name, such as “{names[key]} Madurai”.")
    adults = {plain(r["familyGroupName"]) for r in rows if r["ageCategory"] != "child"}
    for r in [r for r in rows if r["ageCategory"] == "child" and plain(r["familyGroupName"]) not in adults][:3]:
        out.append(f"{r['name']} ({r['familyGroupName']}) is a child without an adult in the family.")
    return out
