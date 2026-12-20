"""Finds people who are on the guest list twice, and joins them into one.

It happens all the time: the organizer uploads a list, and then "Meera Iyer" also answers through the QR code.
Without this she would be counted twice, fed twice and given two chairs.
"""
from __future__ import annotations

import unicodedata
from collections import defaultdict
from typing import Dict, Iterable, List, Optional, Set, Tuple

from .ids import now_iso
from .models import ComfortPreferences, Guest


def plain(text: Optional[str]) -> str:
    """Small letters, single spaces, no dots. Vowel signs in Tamil, Hindi and other scripts are part of the name and stay."""
    text = unicodedata.normalize("NFKC", text or "").casefold()
    return " ".join("".join(c if unicodedata.category(c)[0] in "LMN" else " " for c in text).split())


def _surname(family: Optional[str]) -> str:
    """ "Iyer family" and "Meera Iyer & family" both belong to the Iyers."""
    text = unicodedata.normalize("NFKC", family or "").casefold().strip()
    after_main_guest = text.endswith("& family")
    words = plain(text.removesuffix("& family")).split()
    if not after_main_guest and len(words) > 1 and words[-1] == "family":
        words = words[:-1]
    if not after_main_guest:
        return " ".join(words)
    return words[-1] if len(words) > 1 else ""


def keys(name: str, family: Optional[str]) -> Set[str]:
    """Every way this person could be written. Two records that share one of them are the same person.

    A first name alone is only enough when there is no family name to go with it.
    """
    first, last = plain(name), _surname(family)
    out = {first} if " " in first or not last else set()
    if last and first != last and not first.endswith(f" {last}"):
        out.add(f"{first} {last}")
    return out - {""}


def _could_be_one(a: Optional[str], b: Optional[str]) -> bool:
    """ "Iyer Madurai" and "Iyer Chennai" are two households, so an Arjun Iyer in each is two people."""
    if any((f or "").casefold().strip().endswith("& family") for f in (a, b)):
        return True  # named after whoever filled in the form, not after the family
    x, y = set(_surname(a).split()), set(_surname(b).split())
    return not x or not y or x <= y or y <= x


class Known:
    """The people already on the list, found by name."""

    def __init__(self, guests: Iterable[Guest]):
        self._by: Dict[str, List[Guest]] = defaultdict(list)
        for g in guests:
            self.add(g)

    def add(self, g: Guest) -> None:
        for k in keys(g.name, g.familyGroupName):
            self._by[k].append(g)

    def find(self, name: str, family: Optional[str]) -> Optional[Guest]:
        return next(iter(self.all(name, family)), None)

    def all(self, name: str, family: Optional[str]) -> List[Guest]:
        return list({g.guestId: g for k in sorted(keys(name, family)) for g in self._by.get(k, []) if _could_be_one(family, g.familyGroupName)}.values())


def pairs(guests: List[Guest]) -> List[Tuple[Guest, Guest, bool]]:
    """(one, other, sure) for people who may be listed twice. Not sure: the same name, but one has no family name."""
    by: Dict[str, List[Guest]] = defaultdict(list)
    first: Dict[str, List[Guest]] = defaultdict(list)
    for g in guests:
        for k in keys(g.name, g.familyGroupName):
            by[k].append(g)
        first[plain(g.name)].append(g)
    out: Dict[Tuple[str, str], Tuple[Guest, Guest, bool]] = {}

    def add(a: Guest, b: Guest, sure: bool) -> None:
        if a.guestId != b.guestId and b.guestId not in a.notSameAs and a.guestId not in b.notSameAs:
            # A family that filled in the form themselves knows best, and otherwise the older record stays
            keep, drop = sorted((a, b), key=lambda g: (not g.partyId, g.createdAt, g.guestId))
            out.setdefault((keep.guestId, drop.guestId), (keep, drop, sure))

    for sure, groups in ((True, by), (False, first)):
        for same in groups.values():
            for i, a in enumerate(same[:20]):
                for b in same[i + 1:20]:
                    if _could_be_one(a.familyGroupName, b.familyGroupName) if sure else not (a.familyGroupName and b.familyGroupName):
                        add(a, b, sure)
    return sorted(out.values(), key=lambda p: (not p[2], plain(p[0].name)))


def _sources(g: Guest) -> Dict[str, str]:
    from .registry import noted_by  # here, because it needs the database

    return noted_by("organizer", g, g).origins  # type: ignore[return-value]


def joined(keep: Guest, drop: Guest) -> Guest:
    """One record with what both knew. Where they disagree, `keep` is right; wishes and rules are never lost."""
    later = {e: a for e, a in drop.attendance.items() if a.attendingStatus in ("confirmed", "declined")}
    mine = {e: a for e, a in keep.attendance.items() if a.attendingStatus in ("confirmed", "declined") or e not in later}
    of = lambda g: g.comfortPreferences.model_dump()  # noqa: E731
    both = lambda field: list(dict.fromkeys(i for i in [*getattr(keep, field), *getattr(drop, field)] if i not in (keep.guestId, drop.guestId)))[:50]  # noqa: E731
    return Guest(**{
        **keep.model_dump(),
        "phone": keep.phone or drop.phone,
        "gender": keep.gender or drop.gender,
        "ageCategory": keep.ageCategory or drop.ageCategory,
        "category": drop.category if keep.category == "Family" else keep.category,
        "relationship": keep.relationship or drop.relationship,
        "isCloseFamily": keep.isCloseFamily or drop.isCloseFamily,
        "requiresAccessibleSeat": keep.requiresAccessibleSeat or drop.requiresAccessibleSeat,
        "accessibilityNotes": keep.accessibilityNotes or drop.accessibilityNotes,
        "comfortPreferences": ComfortPreferences(**{k: v or of(drop)[k] for k, v in of(keep).items()}),
        "familyGroupId": keep.familyGroupId or (None if keep.familyGroupName or keep.partyId else drop.familyGroupId),
        "familyGroupName": keep.familyGroupName or drop.familyGroupName,
        "incompatibleGuestIds": both("incompatibleGuestIds"),
        "preferredCompanionIds": both("preferredCompanionIds"),
        "notSameAs": both("notSameAs"),
        "customConstraints": list({c.constraintId: c for c in [*drop.customConstraints, *keep.customConstraints]}.values())[:20],
        "importance": {**drop.importance, **keep.importance},
        "origins": {**_sources(drop), **_sources(keep)},
        "attendance": {**later, **mine},
        "changedAt": now_iso(),
    })
