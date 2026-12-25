"""Commentary page parsing and delivery normalization.

Rules enforced here:
  * A commentary entry only becomes a delivery when the source explicitly
    supplies an over, a ball and the runs off that ball.
  * Entries without those markers stay commentary and are never invented into
    deliveries.
  * Repeated entries are deduplicated; a changed repeat for the same ball is
    recorded as a correction with an incremented revision.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from bs4 import BeautifulSoup, Tag

from ..schemas.delivery import CommentaryEntry, Delivery
from .match_parser import parse_dt
from .score_parser import clean_text

BALL_LABEL_RE = re.compile(r"^(\d{1,3})\.(\d{1,2})$")
COMMENTARY_SELECTOR = "[data-commentary-entry], ul.cb-ltst-wgt-hdr > li, ol.cb-ltst-wgt-hdr > li"


def _bounded_int(value: Any) -> int | None:
    if value is None:
        return None
    text = clean_text(value)
    if not re.fullmatch(r"\d{1,4}", text):
        return None
    return int(text)


def _bool_attr(node: Tag, name: str) -> bool:
    raw = clean_text(node.get(name)).lower()
    return raw in {"1", "true", "yes", "y"}


def _optional_bool_attr(node: Tag, name: str) -> bool | None:
    if node.get(name) is None:
        return None
    return _bool_attr(node, name)


def _ball_fields(node: Tag) -> tuple[str | None, int | None, int | None]:
    label = clean_text(node.get("data-ball-label")) or clean_text(
        node.select_one(".cb-ball-label").get_text(" ", strip=True) if node.select_one(".cb-ball-label") else ""
    )
    over_attr = clean_text(node.get("data-over"))
    ball_attr = clean_text(node.get("data-ball"))

    if over_attr and "." in over_attr:
        label = label or over_attr
        match = BALL_LABEL_RE.match(over_attr)
        if match:
            return over_attr, int(match.group(1)), int(match.group(2))
        return label or None, None, None

    over = _bounded_int(over_attr)
    ball = _bounded_int(ball_attr)
    if not label and over is not None and ball is not None:
        label = f"{over}.{ball}"
    if label:
        match = BALL_LABEL_RE.match(label)
        if match:
            over = int(match.group(1)) if over is None else over
            ball = int(match.group(2)) if ball is None else ball
        else:
            # A marker that is not an over.ball label is not a delivery marker.
            return label, None, None
    return label or None, over, ball


def _entry_text(node: Tag) -> str:
    text_node = node.select_one("[data-commentary-text], .cb-comms")
    text = clean_text(node.get("data-commentary-text")) or (
        clean_text(text_node.get_text(" ", strip=True)) if text_node is not None else ""
    )
    if not text:
        text = clean_text(node.get_text(" ", strip=True))
    return text


def _node_timestamp(node: Tag) -> datetime | None:
    timestamp = parse_dt(node.get("data-timestamp"))
    if timestamp is None:
        time_node = node.select_one("time[datetime]")
        if time_node is not None:
            timestamp = parse_dt(time_node.get("datetime"))
    return timestamp


def parse_commentary(html: str, source_match_id: str) -> list[CommentaryEntry]:
    """Parse public commentary entries. Missing markers simply stay ``None``."""

    soup = BeautifulSoup(html or "", "html.parser")
    entries: list[CommentaryEntry] = []
    for node in soup.select(COMMENTARY_SELECTOR):
        if not isinstance(node, Tag):
            continue
        text = _entry_text(node)
        if not text:
            continue
        label, over, ball = _ball_fields(node)
        entries.append(
            CommentaryEntry(
                source_match_id=source_match_id,
                innings=_bounded_int(node.get("data-innings")) or 1,
                ball_label=label,
                over=over,
                ball=ball,
                text=text,
                batter=clean_text(node.get("data-batter")) or None,
                bowler=clean_text(node.get("data-bowler")) or None,
                runs=_bounded_int(node.get("data-runs")),
                is_wicket=_bool_attr(node, "data-wicket"),
                source_timestamp=_node_timestamp(node),
                source_type="CRICBUZZ",
                data_type="COMMENTARY",
            )
        )
    return entries


def _normalize_extra_type(value: str | None) -> str | None:
    raw = clean_text(value).lower().replace("-", "").replace(" ", "")
    if raw in {"wide", "wd", "wides"}:
        return "wide"
    if raw in {"noball", "nb", "noballs"}:
        return "noball"
    if raw in {"bye", "byes"}:
        return "bye"
    if raw in {"legbye", "legbyes"}:
        return "legbye"
    return None


@dataclass
class DedupeResult:
    deliveries: list[Delivery] = field(default_factory=list)
    duplicates: int = 0
    corrections: int = 0
    out_of_order: int = 0


def _content_without_revision(delivery: Delivery) -> dict[str, Any]:
    return delivery.model_dump(exclude={"revision"})


def _merge_delivery(
    by_key: dict[str, Delivery],
    order: list[str],
    result: DedupeResult,
    delivery: Delivery,
    highest: tuple[int, int, int] | None,
) -> tuple[int, int, int]:
    position = (delivery.innings, delivery.over, delivery.ball)
    existing = by_key.get(delivery.delivery_key)
    if existing is not None and _content_without_revision(existing) == _content_without_revision(delivery):
        # An exact repeat is a duplicate, not a new out-of-order delivery.
        result.duplicates += 1
        return highest if highest is not None else position

    if highest is not None and position < highest:
        result.out_of_order += 1
    if existing is None:
        by_key[delivery.delivery_key] = delivery
        order.append(delivery.delivery_key)
    else:
        by_key[delivery.delivery_key] = delivery.model_copy(update={"revision": existing.revision + 1})
        result.corrections += 1
    return position if highest is None or position > highest else highest


def dedupe_deliveries(incoming: list[Delivery]) -> DedupeResult:
    """Deduplicate by delivery key, tracking corrections and out-of-order items."""

    result = DedupeResult()
    order: list[str] = []
    by_key: dict[str, Delivery] = {}
    highest: tuple[int, int, int] | None = None
    for delivery in incoming:
        highest = _merge_delivery(by_key, order, result, delivery, highest)
    result.deliveries = [by_key[key] for key in order]
    return result


def _delivery_from_node(node: Tag, source_match_id: str) -> Delivery | None:
    label, over, ball = _ball_fields(node)
    if over is None or ball is None or not label or not BALL_LABEL_RE.match(label):
        return None
    runs = _bounded_int(node.get("data-runs"))
    if runs is None:
        # No explicit runs in the source: keep it as commentary, never guess.
        return None
    text = _entry_text(node)
    if not text:
        return None

    extra_type = _normalize_extra_type(node.get("data-extra-type"))
    extras_value = max(0, _bounded_int(node.get("data-extras")) or 0)
    if extra_type in {"wide", "noball"} and extras_value == 0:
        extras_value = runs
    extras_value = min(extras_value, runs)
    extra_applies = extra_type in {"wide", "noball", "bye", "legbye"}
    batter_runs = runs - extras_value if extra_applies else runs
    legal_attr = _optional_bool_attr(node, "data-legal")
    is_legal = legal_attr if legal_attr is not None else extra_type not in {"wide", "noball"}

    return Delivery(
        delivery_key=f"{_bounded_int(node.get('data-innings')) or 1}:{label}",
        source_match_id=source_match_id,
        innings=_bounded_int(node.get("data-innings")) or 1,
        over=over,
        ball=ball,
        ball_label=label,
        batter=clean_text(node.get("data-batter")) or None,
        bowler=clean_text(node.get("data-bowler")) or None,
        runs=runs,
        batter_runs=max(0, batter_runs),
        extras=extras_value,
        extra_type=extra_type,
        is_legal=is_legal,
        is_wicket=_bool_attr(node, "data-wicket"),
        wicket_type=clean_text(node.get("data-wicket-type")) or None,
        description=text,
        source_timestamp=_node_timestamp(node),
        source_type="CRICBUZZ",
        data_type="DELIVERY",
        revision=1,
    )


def parse_deliveries(html: str, source_match_id: str) -> DedupeResult:
    """Extract only explicitly structured delivery records from commentary HTML."""

    soup = BeautifulSoup(html or "", "html.parser")
    raw: list[Delivery] = []
    for node in soup.select(COMMENTARY_SELECTOR):
        if not isinstance(node, Tag):
            continue
        delivery = _delivery_from_node(node, source_match_id)
        if delivery is not None:
            raw.append(delivery)
    return dedupe_deliveries(raw)


def extract_deliveries(entries: list[CommentaryEntry]) -> list[Delivery]:
    """Convert commentary entries that already carry ball and run markers."""

    raw: list[Delivery] = []
    for entry in entries:
        if entry.over is None or entry.ball is None or not entry.ball_label:
            continue
        if not BALL_LABEL_RE.match(entry.ball_label) or entry.runs is None:
            continue
        raw.append(
            Delivery(
                delivery_key=f"{entry.innings}:{entry.ball_label}",
                source_match_id=entry.source_match_id,
                innings=entry.innings,
                over=entry.over,
                ball=entry.ball,
                ball_label=entry.ball_label,
                batter=entry.batter,
                bowler=entry.bowler,
                runs=entry.runs,
                batter_runs=entry.runs,
                extras=0,
                extra_type=None,
                is_legal=True,
                is_wicket=entry.is_wicket,
                wicket_type=None,
                description=entry.text,
                source_timestamp=entry.source_timestamp,
                source_type="CRICBUZZ",
                data_type="DELIVERY",
                revision=1,
            )
        )
    return raw


def sort_deliveries(deliveries: list[Delivery]) -> list[Delivery]:
    return sorted(deliveries, key=lambda item: (item.innings, item.over, item.ball))
