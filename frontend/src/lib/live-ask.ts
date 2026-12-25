import type { CricketMatchUI } from './cricket-api'
import { deriveLiveWindow, parseCricketScore, splitCricketOvers } from './live-window'

function stripTags(value: string): string {
  return value.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}

function teamName(ui: CricketMatchUI, shortOrName: string | null | undefined): string {
  const key = (shortOrName ?? '').toLowerCase()
  if (!key) return ''
  for (const team of [ui.teams.team1, ui.teams.team2]) {
    if (team.short.toLowerCase() === key || team.name.toLowerCase() === key) return team.name || team.short
  }
  return shortOrName ?? ''
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

/**
 * Deterministic, live-feed-grounded answers used when the backend Ask endpoint
 * is unreachable (e.g. the frontend-only preview). Every number comes from this
 * match's own live UI payload; anything else returns null so the caller can show
 * a clear offline message instead of guessing.
 */
export function answerLiveQuestionLocal(
  question: string,
  ui: CricketMatchUI | null | undefined,
): string | null {
  const q = (question ?? '').trim().toLowerCase()
  if (!q || !ui) return null
  const window = deriveLiveWindow(ui)
  if (!window) return null

  const innings = [...ui.innings].sort((a, b) => a.innings_id - b.innings_id)
  const active = innings[innings.length - 1]
  const scoreline =
    innings
      .map((entry) => {
        const label = entry.short_name || entry.batting_team || teamName(ui, entry.short_name)
        return `${label} ${entry.score}${entry.overs ? ` (${entry.overs} ov)` : ''}`
      })
      .join(' · ') || ui.status || 'No score yet'

  const state = window.state

  let target: number | null = null
  let runsNeeded: number | null = null
  let ballsRemaining: number | null = null
  let requiredRunRate: number | null = null
  if (innings.length >= 2) {
    const first = parseCricketScore(innings[0].score)
    const second = parseCricketScore(innings[1].score)
    target = first.runs + 1
    runsNeeded = Math.max(0, target - second.runs)
    ballsRemaining = Math.max(0, window.totalOvers * 6 - splitCricketOvers(innings[1].overs).legalBalls)
    requiredRunRate = runsNeeded > 0 && ballsRemaining > 0 ? round2((runsNeeded / ballsRemaining) * 6) : null
  }

  const latestCommentary = ui.commentary[0]
  const latestText = latestCommentary ? stripTags(latestCommentary.text) : null
  const bowler = ui.current.bowler
  const atCrease = ui.current.at_the_crease

  if (/\b(who won|who wins|the result|final result|winner|who won the match)\b/.test(q)) {
    if (state === 'completed') return ui.status ? `Result: ${ui.status}.` : 'The match is complete.'
    if (state === 'upcoming') return 'The match has not started yet, so there is no result.'
    return `The match is still in progress. Current status: ${ui.status || scoreline}.`
  }

  if (/\b(required run rate|required rate|runs? needed|how many .* need|the target|what is the target|chase|chasing)\b/.test(q)) {
    if (state === 'upcoming') return 'The match has not started yet, so there is no target.'
    if (state === 'live' && innings.length >= 2 && runsNeeded !== null && ballsRemaining !== null) {
      const chasing = teamName(ui, innings[1].short_name || innings[1].batting_team) || ui.teams.team2.name
      if (runsNeeded <= 0) return `${chasing} have passed the target of ${target}.`
      const rrr = requiredRunRate !== null ? ` (required run rate ${requiredRunRate})` : ''
      return `${chasing} need ${runsNeeded} run${runsNeeded === 1 ? '' : 's'} from ${ballsRemaining} balls to chase ${target}${rrr}.`
    }
    if (innings.length >= 2) {
      return `There is no live chase: ${scoreline}.`
    }
    if (active) {
      return `The first innings is still in progress at ${scoreline}; the target is not set yet.`
    }
    return 'There is no chase in progress.'
  }

  if (/\b(who is at the crease|at the crease|who is batting|on strike|batting now|current batter|who is bowling|current bowler)\b/.test(q)) {
    const wantsBowler = /\b(who is bowling|current bowler)\b/.test(q)
    const bowlerLine = bowler
      ? `${bowler.name} is bowling (${bowler.overs} ov, ${bowler.runs} runs, ${bowler.wickets} wicket${bowler.wickets === 1 ? '' : 's'}).`
      : null
    if (wantsBowler) return bowlerLine ?? 'The live feed has not listed the current bowler yet.'
    if (atCrease.length === 0) return 'The live feed has not listed the batters at the crease yet.'
    const batters = atCrease.map(
      (batter) => `${batter.name}${batter.on_strike ? ' (on strike)' : ''} ${batter.runs} off ${batter.balls}`,
    )
    return `At the crease: ${batters.join(' and ')}.${bowlerLine ? ` ${bowlerLine}` : ''}`
  }

  if (/\b(current run rate|run rate breakdown|scoring rate|run rate|\brr\b)\b/.test(q)) {
    const rate = window.currentRunRate === null ? 'not available' : window.currentRunRate.toFixed(2)
    const extras =
      ui.current.recent_overs_raw && ui.current.recent_overs_raw.trim()
        ? ` Recent balls: ${ui.current.recent_overs_raw.trim()}.`
        : ui.current.this_over_balls.length > 0
          ? ` This over: ${ui.current.this_over_balls.join(' ')}.`
          : ''
    return `${scoreline}. Current run rate: ${rate} per over.${extras}`
  }

  if (/\b(summary of the last over|last over|previous over|last six balls)\b/.test(q)) {
    const parts: string[] = []
    const momentum = [...ui.momentum].sort((a, b) => {
      const aNum = Number(/(\d+)/.exec(a.over)?.[1] ?? 0)
      const bNum = Number(/(\d+)/.exec(b.over)?.[1] ?? 0)
      return aNum - bNum
    })
    const latestOver = momentum[momentum.length - 1]
    if (latestOver) parts.push(`${latestOver.over} went for ${latestOver.runs} run${latestOver.runs === 1 ? '' : 's'}.`)
    if (ui.current.this_over_balls.length > 0) parts.push(`This over: ${ui.current.this_over_balls.join(' ')}.`)
    if (ui.current.recent_overs_raw && ui.current.recent_overs_raw.trim()) {
      parts.push(`Recent balls: ${ui.current.recent_overs_raw.trim()}.`)
    }
    if (latestText) parts.push(`Latest: ${latestText}.`)
    if (parts.length > 0) return parts.join(' ')
    return 'The live feed has not published over details for this match yet.'
  }

  if (/\b(last ball|last delivery|previous ball|latest ball)\b/.test(q)) {
    if (latestText) return `Latest: ${latestText}.`
    if (ui.current.this_over_balls.length > 0) return `This over so far: ${ui.current.this_over_balls.join(' ')}.`
    return 'The live feed has not published a delivery for this match yet.'
  }

  if (/\b(when|start|starts|start time|date|time|schedule|venue|where)\b/.test(q)) {
    const parts: string[] = []
    if (state === 'upcoming') parts.push('match has not started yet')
    if (ui.venue) parts.push(`at ${ui.venue}`)
    if (ui.format) parts.push(`${ui.format} format`)
    if (ui.series) parts.push(`in ${ui.series}`)
    if (parts.length > 0) return `This ${parts.join(', ')}.`
    return ui.status || 'The live feed has not supplied venue details for this match.'
  }

  if (/\b(competition|series|tournament|league|format|match type)\b/.test(q)) {
    if (ui.series || ui.format) {
      return [ui.format ? `${ui.format} format` : null, ui.series ? `in ${ui.series}` : null].filter(Boolean).join(' ') + '.'
    }
    return 'The live feed has not named a competition for this match.'
  }

  if (/\b(top scorer|highest scorer|leading scorer|most runs|top batter)\b/.test(q)) {
    const batters = innings.flatMap((entry) =>
      entry.batting.map((row) => ({
        ...row,
        team: teamName(ui, entry.short_name || entry.batting_team) || entry.batting_team,
      })),
    )
    if (batters.length === 0) return 'The live feed does not have batting figures for this match yet.'
    const top = batters.reduce((best, row) => (row.runs > best.runs ? row : best))
    return `${top.name} (${top.team}) is the top scorer in this match with ${top.runs} runs off ${top.balls} balls.`
  }

  if (/\b(sixes|fours|boundaries)\b/.test(q)) {
    const totals = innings.reduce(
      (sum, entry) => ({
        sixes: sum.sixes + (entry.summary_counts?.sixes ?? 0),
        fours: sum.fours + (entry.summary_counts?.fours ?? 0),
      }),
      { sixes: 0, fours: 0 },
    )
    if (innings.some((entry) => entry.summary_counts)) {
      return `The live scorecard shows ${totals.sixes} sixes and ${totals.fours} fours.`
    }
    return 'The live feed does not have boundary counts for this match yet.'
  }

  if (/\b(extras|wides|no-?balls|no balls)\b/.test(q)) {
    const totals = innings.reduce(
      (sum, entry) => ({
        extras: sum.extras + (entry.summary_counts?.extras ?? 0),
        wides: sum.wides + (entry.summary_counts?.wides ?? 0),
        noBalls: sum.noBalls + (entry.summary_counts?.no_balls ?? 0),
      }),
      { extras: 0, wides: 0, noBalls: 0 },
    )
    if (innings.some((entry) => entry.summary_counts)) {
      return `The live scorecard shows ${totals.extras} extras (${totals.wides} wides, ${totals.noBalls} no-balls).`
    }
    return 'The live feed does not have extras data for this match yet.'
  }

  if (/\b(score|scores|scoring|total|runs|status|update|summary|how is .* going|what happened|current)\b/.test(q)) {
    if (state === 'upcoming') return `The match has not started yet. ${ui.status || 'Fixture preview'}`.trim()
    if (innings.length === 0) return ui.status || 'The live feed has not published a score for this match yet.'
    let answer = `${scoreline}.`
    if (state === 'live' && runsNeeded !== null && runsNeeded > 0 && ballsRemaining !== null) {
      const chasing = teamName(ui, innings[1]?.short_name || innings[1]?.batting_team) || ui.teams.team2.name
      answer += ` ${chasing} need ${runsNeeded} run${runsNeeded === 1 ? '' : 's'} from ${ballsRemaining} balls.`
    }
    if (state === 'completed' && ui.status) answer += ` ${ui.status}.`
    return answer
  }

  return null
}
