"""Scorecard HTML parsing.

The parser reads the publicly served match page markup. It is deliberately
tolerant of missing fields: absent values stay at their safe defaults instead of
being estimated.
"""

from __future__ import annotations

import re
from typing import Any

from bs4 import BeautifulSoup, Tag

from ..schemas.score import BattingRow, BowlingRow, ExtrasBreakdown, InningsScorecard, Scorecard

SCORE_RE = re.compile(r"(\d{1,4})\s*(?:/\s*(\d{1,2}))?\s*(?:\(\s*(\d{1,3}(?:\.\d)?)\s*\))?")
OVERS_RE = re.compile(r"^(\d{1,3})(?:\.(\d))?$")


def clean_text(value: Any) -> str:
    if value is None:
        return ""
    return re.sub(r"\s+", " ", str(value)).strip()


def to_int(value: Any, default: int = 0) -> int:
    if value is None:
        return default
    match = re.search(r"-?\d+", str(value))
    return int(match.group()) if match else default


def to_float(value: Any, default: float = 0.0) -> float:
    if value is None:
        return default
    match = re.search(r"-?\d+(?:\.\d+)?", str(value))
    return float(match.group()) if match else default


def overs_to_balls(overs: str | None) -> int | None:
    value = (overs or "").strip()
    if not value:
        return None
    match = OVERS_RE.match(value)
    if not match:
        return None
    completed = int(match.group(1))
    balls = min(5, int(match.group(2))) if match.group(2) is not None else 0
    return completed * 6 + balls


def balls_to_overs(balls: int) -> str:
    return f"{balls // 6}.{balls % 6}" if balls % 6 else str(balls // 6)


def parse_score_line(text: str | None) -> dict[str, Any]:
    value = clean_text(text)
    if not value:
        return {}
    match = SCORE_RE.search(value)
    if not match:
        return {}
    runs = int(match.group(1))
    wickets = int(match.group(2)) if match.group(2) is not None else 0
    overs = match.group(3) or ""
    return {"runs": runs, "wickets": wickets, "overs": overs}


def _team_short(name: str, explicit: str | None = None) -> str:
    if explicit and clean_text(explicit):
        return clean_text(explicit).upper()[:5]
    words = re.findall(r"[A-Za-z0-9]+", name)
    if not words:
        return "UNK"
    initials = "".join(word[0] for word in words).upper()
    return (initials or words[0][:3].upper())[:4]


def _cell(row: Tag, *selectors: str) -> str:
    for selector in selectors:
        node = row.select_one(selector)
        if node is not None:
            return clean_text(node.get_text(" ", strip=True))
    return ""


def _parse_batting_rows(section: Tag) -> list[BattingRow]:
    rows: list[BattingRow] = []
    candidates = section.select(
        "table.cb-batting tbody tr, table[data-cb-table='batting'] tbody tr, [data-cb-batting] tbody tr"
    )
    for row in candidates:
        if not isinstance(row, Tag):
            continue
        name = clean_text(row.get("data-player")) or _cell(row, ".cb-player", "td:first-child")
        if not name or name.lower() in {"extras", "total", "did not bat", "fall of wickets"}:
            continue
        dismissal_raw = clean_text(row.get("data-status")) or _cell(row, ".cb-dismissal")
        status_attr = clean_text(row.get("data-batting-status")).lower()
        if status_attr in {"not-batted", "yet-to-bat"}:
            status = "not-batted"
        elif dismissal_raw:
            status = "not-out" if dismissal_raw.lower() in {"not out", "not-out", "retired hurt"} else "out"
        else:
            status = "not-out"
        runs = to_int(row.get("data-runs")) if row.get("data-runs") is not None else to_int(_cell(row, ".cb-runs"))
        balls = to_int(row.get("data-balls")) if row.get("data-balls") is not None else to_int(_cell(row, ".cb-balls"))
        fours = to_int(row.get("data-fours")) if row.get("data-fours") is not None else to_int(_cell(row, ".cb-fours"))
        sixes = to_int(row.get("data-sixes")) if row.get("data-sixes") is not None else to_int(_cell(row, ".cb-sixes"))
        sr_raw = row.get("data-sr")
        if sr_raw is None:
            sr_raw = _cell(row, ".cb-sr")
        strike_rate = to_float(sr_raw) if sr_raw not in (None, "") else (round(runs / balls * 100, 2) if balls else 0.0)
        rows.append(
            BattingRow(
                name=name,
                runs=runs,
                balls=balls,
                fours=fours,
                sixes=sixes,
                strike_rate=strike_rate,
                dismissal=dismissal_raw or None,
                status=status,
            )
        )
    return rows


def _parse_bowling_rows(section: Tag) -> list[BowlingRow]:
    rows: list[BowlingRow] = []
    candidates = section.select(
        "table.cb-bowling tbody tr, table[data-cb-table='bowling'] tbody tr, [data-cb-bowling] tbody tr"
    )
    for row in candidates:
        if not isinstance(row, Tag):
            continue
        name = clean_text(row.get("data-player")) or _cell(row, ".cb-player", "td:first-child")
        if not name or name.lower() in {"bowler", "total"}:
            continue
        overs = clean_text(row.get("data-overs")) or _cell(row, ".cb-overs")
        maidens = to_int(row.get("data-maidens")) if row.get("data-maidens") is not None else to_int(_cell(row, ".cb-maidens"))
        runs_raw = row.get("data-runs") if row.get("data-runs") is not None else row.get("data-runs-conceded")
        runs_conceded = to_int(runs_raw) if runs_raw is not None else to_int(_cell(row, ".cb-runs"))
        wickets = to_int(row.get("data-wickets")) if row.get("data-wickets") is not None else to_int(_cell(row, ".cb-wickets"))
        econ_raw = row.get("data-econ")
        if econ_raw is None:
            econ_raw = _cell(row, ".cb-econ")
        balls = overs_to_balls(overs)
        economy = to_float(econ_raw) if econ_raw not in (None, "") else (round(runs_conceded / balls * 6, 2) if balls else 0.0)
        wides = to_int(row.get("data-wides")) if row.get("data-wides") is not None else to_int(_cell(row, ".cb-wides"))
        noballs = to_int(row.get("data-noballs")) if row.get("data-noballs") is not None else to_int(_cell(row, ".cb-noballs"))
        rows.append(
            BowlingRow(
                name=name,
                overs=overs,
                maidens=maidens,
                runs_conceded=runs_conceded,
                wickets=wickets,
                economy=economy,
                wides=wides,
                noballs=noballs,
            )
        )
    return rows


def _parse_extras(section: Tag) -> ExtrasBreakdown:
    node = section.select_one("[data-cb-extras], .cb-extras")
    if node is None:
        return ExtrasBreakdown()

    def attr_or_zero(name: str) -> int:
        raw = node.get(name)
        return to_int(raw) if raw is not None else 0

    return ExtrasBreakdown(
        total=attr_or_zero("data-total"),
        wides=attr_or_zero("data-wides"),
        noballs=attr_or_zero("data-noballs"),
        byes=attr_or_zero("data-byes"),
        leg_byes=attr_or_zero("data-leg-byes"),
    )


def parse_scorecard(html: str) -> Scorecard:
    """Parse every innings block that is present on the page."""

    soup = BeautifulSoup(html or "", "html.parser")
    sections = soup.select("section[data-cb-innings]")
    if not sections:
        sections = soup.select("[data-cb-innings]")

    innings_list: list[InningsScorecard] = []
    for index, section in enumerate(sections, start=1):
        if not isinstance(section, Tag):
            continue
        innings_no = to_int(section.get("data-cb-innings") or section.get("data-innings"), index) or index
        team = clean_text(section.get("data-team")) or _cell(section, ".cb-scrd-hdr-rw .cb-team", "h3")
        if not team:
            team = f"Innings {innings_no}"
        short = _team_short(team, section.get("data-team-short"))
        runs = to_int(section.get("data-runs")) if section.get("data-runs") is not None else 0
        wickets = to_int(section.get("data-wickets")) if section.get("data-wickets") is not None else 0
        overs = clean_text(section.get("data-overs"))
        if section.get("data-runs") is None:
            header = _cell(section, ".cb-scrd-hdr-rw", "header")
            parsed = parse_score_line(header)
            runs = parsed.get("runs", runs)
            wickets = parsed.get("wickets", wickets)
            overs = parsed.get("overs", overs)
        legal_balls = overs_to_balls(overs)
        run_rate = to_float(section.get("data-run-rate")) if section.get("data-run-rate") is not None else (
            round(runs / legal_balls * 6, 2) if legal_balls else 0.0
        )
        innings_list.append(
            InningsScorecard(
                innings=innings_no,
                team=team,
                team_short=short,
                runs=runs,
                wickets=wickets,
                overs=overs,
                run_rate=run_rate,
                extras=_parse_extras(section),
                batting=_parse_batting_rows(section),
                bowling=_parse_bowling_rows(section),
            )
        )
    innings_list.sort(key=lambda item: item.innings)
    return Scorecard(innings=innings_list)
