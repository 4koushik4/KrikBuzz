from __future__ import annotations

from datetime import datetime, timezone

from app.parsers.delivery_parser import dedupe_deliveries, parse_commentary, parse_deliveries, sort_deliveries
from app.parsers.match_parser import parse_match_listing, parse_match_page
from app.parsers.score_parser import parse_scorecard

from conftest import load_fixture


def test_discovers_every_listed_match_and_collapses_duplicates() -> None:
    items = parse_match_listing(load_fixture("live_scores.html"))
    ids = [item.source_match_id for item in items]
    assert ids == ["118724", "118725", "118726", "118727"]
    assert len(ids) == len(set(ids))


def test_live_match_listing_extracts_scores_teams_and_context() -> None:
    items = {item.source_match_id: item for item in parse_match_listing(load_fixture("live_scores.html"))}
    live = items["118724"]
    assert live.state == "live"
    assert live.title == "India vs Australia"
    assert live.competition == "Indian Premier League 2026"
    assert live.format == "T20"
    assert live.venue == "Wankhede Stadium, Mumbai"
    assert live.status_text == "Australia need 34 runs in 24 balls"
    assert [team.name for team in live.teams] == ["India", "Australia"]
    assert [team.short for team in live.teams] == ["IND", "AUS"]
    assert live.innings[0].runs == 162 and live.innings[0].wickets == 6 and live.innings[0].overs == "20"
    assert live.innings[1].runs == 129 and live.innings[1].wickets == 4 and live.innings[1].overs == "16"
    assert live.innings[0].legal_balls == 120
    assert live.scoreline == "IND 162/6 (20) · AUS 129/4 (16)"
    assert live.start_time == datetime(2026, 12, 25, 14, 0, tzinfo=timezone.utc)
    assert live.source_url and live.source_url.endswith("/live-cricket-scores/118724/india-vs-australia-3rd-t20i")


def test_upcoming_fixture_has_no_fabricated_innings() -> None:
    items = {item.source_match_id: item for item in parse_match_listing(load_fixture("live_scores.html"))}
    upcoming = items["118726"]
    assert upcoming.state == "upcoming"
    assert upcoming.innings == []
    assert upcoming.scoreline == "Match starts at 09:00 GMT"
    assert upcoming.format == "T20"


def test_completed_match_is_classified_as_completed() -> None:
    items = {item.source_match_id: item for item in parse_match_listing(load_fixture("live_scores.html"))}
    completed = items["118727"]
    assert completed.state == "completed"
    assert completed.format == "ODI"
    assert completed.innings[1].wickets == 10


def test_parser_handles_missing_and_invalid_html_without_inventing_data() -> None:
    assert parse_match_listing("") == []
    assert parse_match_listing("<html><body><p>nothing here</p></body></html>") == []

    html = """
    <div class="cb-mt-s-item">
      <a href="/live-cricket-scores/99123/alpha-vs-beta">Alpha vs Beta</a>
    </div>
    """
    items = parse_match_listing(html)
    assert len(items) == 1
    item = items[0]
    assert item.source_match_id == "99123"
    assert item.title == "Alpha vs Beta"
    assert [team.short for team in item.teams] == ["A", "B"]
    assert item.innings == []
    assert item.format == "T20" or item.format is None


def test_match_page_parses_teams_and_full_scorecard() -> None:
    fields = parse_match_page(load_fixture("match_page.html"), "118724")
    assert fields.has_match_info is True
    assert fields.title == "India vs Australia"
    assert fields.venue == "Wankhede Stadium, Mumbai"
    assert fields.status_text == "Australia need 34 runs in 24 balls"
    assert [team.short for team in fields.teams] == ["IND", "AUS"]
    assert len(fields.scorecard.innings) == 2

    first = fields.scorecard.innings[0]
    assert first.innings == 1
    assert first.team == "India"
    assert (first.runs, first.wickets, first.overs) == (162, 6, "20")
    assert first.run_rate == 8.1
    assert first.extras.total == 21 and first.extras.wides == 7 and first.extras.noballs == 1
    assert [row.name for row in first.batting] == ["Rohit Sharma", "Virat Kohli", "Suryakumar Yadav"]
    assert first.batting[0].status == "out"
    assert first.batting[0].dismissal == "c Carey b Starc"
    assert first.batting[1].status == "not-out"
    assert first.bowling[0].name == "Mitchell Starc"
    assert first.bowling[0].wickets == 2 and first.bowling[0].overs == "4"


def test_scorecard_missing_fields_stay_empty() -> None:
    html = """
    <section data-cb-innings="1" data-team="Team X">
      <table class="cb-batting"><tbody><tr><td>Player One</td></tr></tbody></table>
    </section>
    """
    scorecard = parse_scorecard(html)
    assert len(scorecard.innings) == 1
    innings = scorecard.innings[0]
    assert innings.runs == 0 and innings.wickets == 0 and innings.overs == ""
    assert innings.batting[0].name == "Player One"
    assert innings.batting[0].runs == 0
    assert innings.bowling == []
    assert parse_scorecard("").innings == []


def test_commentary_entries_are_distinct_from_verified_deliveries() -> None:
    html = load_fixture("commentary.html")
    entries = parse_commentary(html, "118724")
    assert len(entries) == 8
    drinks = [entry for entry in entries if "Drinks break" in entry.text][0]
    assert drinks.over is None and drinks.ball is None and drinks.runs is None

    result = parse_deliveries(html, "118724")
    assert [delivery.ball_label for delivery in result.deliveries] == ["16.1", "16.2", "16.3", "16.4", "15.6"]
    assert result.duplicates == 1
    assert result.corrections == 1
    assert result.out_of_order == 1
    # The drinks break never becomes a delivery record.
    assert all("Drinks" not in delivery.description for delivery in result.deliveries)

    by_label = {delivery.ball_label: delivery for delivery in result.deliveries}
    assert by_label["16.1"].runs == 4 and by_label["16.1"].is_legal is True
    assert by_label["16.2"].extra_type == "wide"
    assert by_label["16.2"].extras == 1 and by_label["16.2"].batter_runs == 0
    assert by_label["16.2"].is_legal is False
    assert by_label["16.3"].runs == 2 and by_label["16.3"].revision == 2
    assert by_label["16.4"].is_wicket is True and by_label["16.4"].wicket_type == "caught"

    ordered = sort_deliveries(result.deliveries)
    assert [delivery.ball_label for delivery in ordered][:2] == ["15.6", "16.1"]


def test_dedupe_detects_out_of_order_and_repeated_records() -> None:
    html = load_fixture("commentary.html")
    result = parse_deliveries(html, "118724")
    ordered = sort_deliveries(result.deliveries)
    repeated = ordered + ordered
    again = dedupe_deliveries(repeated)
    assert len(again.deliveries) == len(result.deliveries)
    assert again.duplicates == len(result.deliveries)
    assert again.corrections == 0
    assert again.out_of_order == 0
