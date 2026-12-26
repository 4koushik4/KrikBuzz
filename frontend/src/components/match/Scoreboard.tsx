import type { MatchSnapshot } from '../../lib/types'
import { cn } from '../../lib/utils'
import { OverStrip } from './OverStrip'

export function situationLine(snapshot: MatchSnapshot): string {
  const { progress, match } = snapshot
  const team = snapshot.scorecard.battingTeam
  const first = progress.firstInnings

  if (progress.cycleComplete && first) {
    const chase = progress.runs
    const defend = first.runs
    if (chase > defend) return `Match complete · ${team.name} won by ${10 - progress.wickets} wicket${10 - progress.wickets === 1 ? '' : 's'}.`
    if (defend > chase) return `Match complete · ${match.teamA} won by ${defend - chase} run${defend - chase === 1 ? '' : 's'}.`
    return 'Match complete · scores are level.'
  }
  if (progress.inningsBreak) {
    return `Innings break · ${match.teamB} need ${progress.runs + 1} from ${match.totalOvers} overs.`
  }
  if (progress.innings === 2 && first) {
    const target = first.runs + 1
    const need = target - progress.runs
    const ballsLeft = match.totalOvers * 6 - progress.legalBalls
    if (need <= 0) return `${team.name} passed the target of ${target}.`
    const requiredRate = ballsLeft > 0 ? ((need / ballsLeft) * 6).toFixed(2) : '—'
    return `Need ${need} from ${ballsLeft} balls · RRR ${requiredRate}`
  }
  if (!progress.matchStarted) {
    return `${match.teamA} batting first · T${match.totalOvers}`
  }
  return `Batting first · ${match.teamB} bowling`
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
    <section className="neon-card overflow-hidden" aria-label="Live scoreboard">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 px-4 py-2.5 text-xs sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="size-2 shrink-0 animate-pulse-live rounded-full bg-primary" aria-hidden="true" />
          <span className="font-bold uppercase tracking-wider text-primary">Live</span>
          <span className="hidden truncate text-muted sm:inline">· {match.venue}</span>
        </div>
        <span className="shrink-0 text-muted tabular-nums">
          {progress.innings === 1 ? '1st inn' : '2nd inn'} · T{match.totalOvers}
        </span>
      </header>

      <div className="grid gap-5 px-4 py-5 sm:px-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">{battingTeam.name}</p>
          <div className="mt-1.5 flex flex-wrap items-end gap-x-4 gap-y-1">
            <p className="font-display text-6xl font-extrabold leading-[0.86] tracking-tight text-foreground tabular-nums sm:text-7xl">
              {score.runs}
              <span className="mx-0.5 text-3xl text-muted/60 sm:text-4xl">/</span>
              {score.wickets}
            </p>
            <div className="pb-1 text-sm text-muted tabular-nums">
              <p>
                <span className="font-semibold text-foreground">{score.overs}</span> / {match.totalOvers} ov
              </p>
              <p>
                RR <span className="font-semibold text-foreground">{score.runRate.toFixed(2)}</span>
              </p>
            </div>
          </div>
          <p className="mt-2.5 text-sm font-medium text-muted text-pretty">{situationLine(snapshot)}</p>
        </div>

        <dl className="grid grid-cols-2 gap-2.5 lg:grid-cols-1 lg:gap-2">
          <TeamTile
            code={match.teamAShort}
            name={match.teamA}
            active={progress.innings === 1 && !progress.inningsBreak}
            score={
              firstCard
                ? `${firstCard.score.runs}/${firstCard.score.wickets}`
                : progress.innings === 1
                  ? `${progress.runs}/${progress.wickets}`
                  : '—'
            }
            overs={firstCard ? firstCard.score.overs : progress.innings === 1 ? progress.overs : ''}
          />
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
        <OverStrip balls={snapshot.recentBalls} overNumber={progress.overNumber} className="border-t border-border/80 bg-surface-2/40" />
      ) : null}

      <div className="grid divide-y divide-border/70 border-t border-border/80 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
        <div className="px-4 py-3.5 sm:px-5">
          <p className="eyebrow">At the crease</p>
          {progress.striker ? (
            <ul className="mt-2 space-y-1.5">
              {[
                { name: progress.striker, onStrike: true, row: strikerRow },
                { name: progress.nonStriker, onStrike: false, row: nonStrikerRow },
              ]
                .filter((item): item is { name: string; onStrike: boolean; row: typeof strikerRow } => Boolean(item.name))
                .map(({ name, onStrike, row }) => (
                  <li key={name} className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-sm font-semibold text-foreground">
                      {name}
                      {onStrike ? <span className="ml-1 text-primary" aria-label="on strike">*</span> : null}
                    </span>
                    {row && row.status !== 'yet-to-bat' ? (
                      <span className="shrink-0 text-sm tabular-nums">
                        <span className="font-semibold text-foreground">{row.runs}</span>
                        <span className="text-muted"> ({row.balls})</span>
                      </span>
                    ) : (
                      <span className="shrink-0 text-xs text-muted">new</span>
                    )}
                  </li>
                ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-muted">Next pair incoming.</p>
          )}
        </div>

        <div className="px-4 py-3.5 sm:px-5">
          <p className="eyebrow">Bowling</p>
          {progress.nextBowler ? (
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span className="truncate text-sm font-semibold text-foreground">{progress.nextBowler}</span>
              <span className="shrink-0 text-sm tabular-nums">
                {bowlerRow && bowlerRow.legalBalls > 0 ? (
                  <>
                    <span className="font-semibold text-foreground">
                      {bowlerRow.wickets}/{bowlerRow.runsConceded}
                    </span>
                    <span className="text-muted"> ({bowlerRow.overs})</span>
                  </>
                ) : (
                  <span className="text-xs text-muted">opening spell</span>
                )}
              </span>
            </div>
          ) : (
            <p className="mt-2 text-sm text-muted">No bowler active.</p>
          )}
          <p className="mt-1.5 text-xs text-muted tabular-nums">
            {score.fours} fours · {score.sixes} sixes · {score.extras.total} extras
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
        'flex min-w-0 items-center gap-2 rounded-xl border px-3 py-2 lg:min-w-[216px]',
        active ? 'border-primary/60 bg-primary/10' : 'border-border bg-surface-2/60',
      )}
    >
      <span
        className={cn(
          'flex size-8 shrink-0 items-center justify-center rounded-lg font-display text-sm font-bold',
          active ? 'bg-primary text-primary-foreground' : 'bg-surface text-muted',
        )}
        aria-hidden="true"
      >
        {code}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-semibold text-foreground">{name}</p>
        <p className="text-xs text-muted tabular-nums">
          {score}
          {overs ? ` · ${overs}` : ''}
        </p>
      </div>
    </div>
  )
}
