import type { MatchSnapshot } from '../../lib/types'
import { cn } from '../../lib/utils'
import { Badge } from '../ui/Badge'
import { OverStrip } from './OverStrip'

export function situationLine(snapshot: MatchSnapshot): string {
  const { progress, match } = snapshot
  const team = snapshot.scorecard.battingTeam
  const first = progress.firstInnings

  if (progress.cycleComplete && first) {
    const chase = progress.runs
    const defend = first.runs
    if (chase > defend) return `Match complete · ${team.name} chased ${defend + 1} with ${10 - progress.wickets} wicket${10 - progress.wickets === 1 ? '' : 's'} in hand.`
    if (defend > chase) return `Match complete · ${match.teamA} won by ${defend - chase} run${defend - chase === 1 ? '' : 's'}.`
    return 'Match complete · scores are level.'
  }
  if (progress.inningsBreak) {
    return `Innings break · ${team.name} posted ${progress.runs}/${progress.wickets} in ${progress.overs} overs. ${match.teamB} will chase ${progress.runs + 1}.`
  }
  if (progress.innings === 2 && first) {
    const target = first.runs + 1
    const need = target - progress.runs
    const ballsLeft = match.totalOvers * 6 - progress.legalBalls
    if (need <= 0) return `${team.name} have passed the target of ${target}.`
    const requiredRate = ballsLeft > 0 ? ((need / ballsLeft) * 6).toFixed(2) : '—'
    return `Chasing ${target} · need ${need} run${need === 1 ? '' : 's'} from ${ballsLeft} ball${ballsLeft === 1 ? '' : 's'} · RRR ${requiredRate}`
  }
  if (!progress.matchStarted) {
    return `Batting first · ${match.teamA} open against ${match.teamB}. T${match.totalOvers} showdown.`
  }
  return `Batting first · ${match.teamB} are waiting in the field.`
}

interface ScoreboardProps {
  snapshot: MatchSnapshot
}

export function Scoreboard({ snapshot }: ScoreboardProps) {
  const { match, progress, scorecard } = snapshot
  const { score, battingTeam, batting, bowling } = scorecard

  const strikerRow = batting.find((row) => row.name === progress.striker)
  const nonStrikerRow = batting.find((row) => row.name === progress.nonStriker)
  const bowlerRow = progress.nextBowler ? bowling.find((row) => row.name === progress.nextBowler) : undefined
  const firstCard = snapshot.firstInningsCard

  return (
    <section className="panel overflow-hidden" aria-label="Live scoreboard">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-2.5">
          <span className="relative flex size-2.5" aria-hidden="true">
            <span className="absolute inline-flex size-full animate-pulse-live rounded-full bg-primary" />
            <span className="relative inline-flex size-2.5 rounded-full bg-primary" />
          </span>
          <span className="eyebrow text-primary">Live</span>
          <span className="hidden text-xs text-muted sm:inline">· {match.venue}</span>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone="outline">{progress.innings === 1 ? '1st innings' : '2nd innings'}</Badge>
          <Badge tone="outline">T{match.totalOvers}</Badge>
          <Badge tone="outline">Cycle {progress.cycle}</Badge>
        </div>
      </header>

      <div className="grid gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div>
          <p className="eyebrow text-foreground/80">{battingTeam.name}</p>
          <div className="mt-2 flex flex-wrap items-end gap-x-5 gap-y-2">
            <p className="font-display text-7xl font-extrabold leading-[0.85] tracking-tight tabular-nums sm:text-8xl">
              {score.runs}
              <span className="mx-0.5 text-4xl text-muted/70 sm:text-5xl">/</span>
              {score.wickets}
            </p>
            <div className="pb-1 text-sm text-muted">
              <p className="tabular-nums">
                <span className="font-semibold text-foreground">{score.overs}</span> / {match.totalOvers} overs
              </p>
              <p className="tabular-nums">
                Run rate <span className="font-semibold text-foreground">{score.runRate.toFixed(2)}</span>
              </p>
            </div>
          </div>
          <p className="mt-3 max-w-2xl text-sm text-muted text-pretty">{situationLine(snapshot)}</p>
        </div>

        <dl className="flex items-center gap-3 lg:flex-col lg:items-stretch">
          <TeamTile
            code={match.teamAShort}
            name={match.teamA}
            active={progress.innings === 1 && !progress.inningsBreak}
            score={firstCard ? `${firstCard.score.runs}/${firstCard.score.wickets}` : progress.innings === 1 ? `${progress.runs}/${progress.wickets}` : '—'}
            overs={firstCard ? firstCard.score.overs : progress.innings === 1 ? progress.overs : ''}
          />
          <div className="eyebrow px-0.5 text-center lg:hidden">vs</div>
          <TeamTile
            code={match.teamBShort}
            name={match.teamB}
            active={progress.innings === 2}
            score={progress.innings === 2 ? `${progress.runs}/${progress.wickets}` : '—'}
            overs={progress.innings === 2 ? progress.overs : ''}
          />
        </dl>
      </div>

      {!progress.inningsComplete ? (
        <OverStrip balls={snapshot.recentBalls} overNumber={progress.overNumber} className="border-t border-border/80" />
      ) : null}

      <div className="grid divide-y divide-border/70 border-t border-border/80 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
        <div className="px-4 py-4 sm:px-6">
          <p className="eyebrow">At the crease</p>
          {progress.striker ? (
            <ul className="mt-2.5 space-y-2">
              {[
                { name: progress.striker, onStrike: true, row: strikerRow },
                { name: progress.nonStriker, onStrike: false, row: nonStrikerRow },
              ]
                .filter((item): item is { name: string; onStrike: boolean; row: typeof strikerRow } => Boolean(item.name))
                .map(({ name, onStrike, row }) => (
                  <li key={name} className="flex items-baseline justify-between gap-3">
                    <span className="truncate text-sm font-semibold">
                      {name}
                      {onStrike ? <span className="ml-1 text-primary" aria-label="on strike">*</span> : null}
                    </span>
                    {row && row.status !== 'yet-to-bat' ? (
                      <span className="text-sm tabular-nums">
                        <span className="font-semibold text-foreground">{row.runs}</span>
                        <span className="text-muted"> ({row.balls})</span>
                        <span className="ml-2 hidden text-xs text-muted sm:inline">SR {row.strikeRate.toFixed(1)}</span>
                      </span>
                    ) : (
                      <span className="text-xs text-muted">new batter</span>
                    )}
                  </li>
                ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-muted">Innings complete - next pair is on the way.</p>
          )}
        </div>
        <div className="px-4 py-4 sm:px-6">
          <p className="eyebrow">Bowling</p>
          {progress.nextBowler ? (
            <div className="mt-2.5 flex items-baseline justify-between gap-3">
              <span className="truncate text-sm font-semibold">{progress.nextBowler}</span>
              <span className="text-sm tabular-nums">
                {bowlerRow && bowlerRow.legalBalls > 0 ? (
                  <>
                    <span className="font-semibold text-foreground">
                      {bowlerRow.wickets}/{bowlerRow.runsConceded}
                    </span>
                    <span className="text-muted"> · {bowlerRow.overs} ov</span>
                  </>
                ) : (
                  <span className="text-xs text-muted">into the attack</span>
                )}
              </span>
            </div>
          ) : (
            <p className="mt-2 text-sm text-muted">No bowler in action.</p>
          )}
          <p className="mt-2 text-xs text-muted tabular-nums">
            This innings: {score.fours} fours · {score.sixes} sixes · {score.dotBalls} dots · {score.extras.total} extras
          </p>
        </div>
      </div>
    </section>
  )
}

function TeamTile({
  code,
  name,
  active,
  score,
  overs,
}: {
  code: string
  name: string
  active: boolean
  score: string
  overs: string
}) {
  return (
    <div
      className={cn(
        'flex min-w-0 flex-1 items-center gap-2.5 rounded-xl border px-3 py-2 lg:min-w-[232px]',
        active ? 'border-primary/50 bg-primary/5' : 'border-border bg-surface-2/60',
      )}
    >
      <span
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-lg font-display text-sm font-bold tracking-wide',
          active ? 'bg-primary text-primary-foreground' : 'bg-surface-2 text-muted',
        )}
        aria-hidden="true"
      >
        {code}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-semibold text-foreground/90">{name}</p>
        <p className="text-xs text-muted tabular-nums">
          {score}
          {overs ? ` · ${overs} ov` : ''}
        </p>
      </div>
      {active ? <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-label="Batting now" /> : null}
    </div>
  )
}
