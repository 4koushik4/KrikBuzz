"""Scorecard schemas."""

from __future__ import annotations

from pydantic import BaseModel, Field


class BattingRow(BaseModel):
    name: str
    runs: int = 0
    balls: int = 0
    fours: int = 0
    sixes: int = 0
    strike_rate: float = 0
    dismissal: str | None = None
    status: str = "not-batted"


class BowlingRow(BaseModel):
    name: str
    overs: str = ""
    maidens: int = 0
    runs_conceded: int = 0
    wickets: int = 0
    economy: float = 0
    wides: int = 0
    noballs: int = 0


class ExtrasBreakdown(BaseModel):
    total: int = 0
    wides: int = 0
    noballs: int = 0
    byes: int = 0
    leg_byes: int = 0


class InningsScorecard(BaseModel):
    innings: int
    team: str
    team_short: str
    runs: int = 0
    wickets: int = 0
    overs: str = ""
    run_rate: float = 0
    extras: ExtrasBreakdown = Field(default_factory=ExtrasBreakdown)
    batting: list[BattingRow] = Field(default_factory=list)
    bowling: list[BowlingRow] = Field(default_factory=list)


class Scorecard(BaseModel):
    innings: list[InningsScorecard] = Field(default_factory=list)
