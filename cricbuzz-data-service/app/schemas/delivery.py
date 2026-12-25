"""Schemas for commentary entries and verified delivery records."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

SourceType = Literal["CRICBUZZ", "SIMULATOR", "MANUAL"]
DataType = Literal["DELIVERY", "COMMENTARY", "SCORE_SNAPSHOT", "SCORECARD"]


class CommentaryEntry(BaseModel):
    """A text entry from the public commentary feed.

    Commentary entries are kept separate from delivery records: an entry only
    becomes a delivery when the source explicitly labels an over and ball.
    """

    source_match_id: str
    innings: int = 1
    ball_label: str | None = None
    over: int | None = None
    ball: int | None = None
    text: str
    batter: str | None = None
    bowler: str | None = None
    runs: int | None = None
    is_wicket: bool = False
    source_timestamp: datetime | None = None
    source_type: SourceType = "CRICBUZZ"
    data_type: DataType = "COMMENTARY"


class Delivery(BaseModel):
    """Normalized, verified delivery record.

    Every field here is taken from an entry that explicitly carried an over and
    a ball. Nothing is synthesized to fill gaps.
    """

    delivery_key: str
    source_match_id: str
    innings: int
    over: int
    ball: int
    ball_label: str
    batter: str | None = None
    bowler: str | None = None
    runs: int = 0
    batter_runs: int = 0
    extras: int = 0
    extra_type: str | None = None
    is_legal: bool = True
    is_wicket: bool = False
    wicket_type: str | None = None
    description: str = ""
    source_timestamp: datetime | None = None
    source_type: SourceType = "CRICBUZZ"
    data_type: DataType = "DELIVERY"
    revision: int = Field(default=1, ge=1)
