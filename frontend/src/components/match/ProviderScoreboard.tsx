import { CalendarClock, RefreshCw } from 'lucide-react'
import { useNow } from '../../hooks/useNow'
import { chaseFromSnapshot, formatMatchTime, timeUntil } from '../../lib/provider'
import type { ProviderMatchDetail } from '../../lib/types'
import { relativeTime } from '../../lib/utils'
import { TeamLogo } from '../matches/MatchCard'

/** Scoreboard for a provider-synced match: snapshot totals only, never invented deliveries. */
export function ProviderScoreboard({ detail }: { detail: ProviderMatchDetail }) {
  const { match, snapshot } = detail
  const now = useNow(30_000)
  const chase = chaseFromSnapshot(snapshot)

  const teams = [
    { name: match.teamA, short: match.teamAShort, image: match.teamAImage },
    { name: match.teamB, short: match.teamBShort, image: match.teamBImage },
  ]

  return (
    <section className="panel overflow-hidden" aria-label="Scoreboard">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 px-4 py-2.5 sm:px-5">
        <span className="eyebrow text-primary">{match.competition ?? 'Cricket fixture'}</span>
        <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wide text-muted">
          <RefreshCw className="size-3" aria-hidden="true" />
          {detail.lastSyncedAt ? `Last updated ${relativeTime(detail.lastSyncedAt, now)}` : 'Awaiting sync'}
        </span>
      </header>

      <div className="divide-y divide-border/60">
        {teams.map((team) => {
          const innings = snapshot.innings.find((entry) => entry.teamShort === team.short)
          const isChasing = snapshot.state === 'live' && snapshot.innings[1]?.teamShort === team.short
          return (
            <div key={team.short} className="flex items-center gap-3.5 px-4 py-4 sm:px-5">
              <TeamLogo name={team.name} image={team.image} className="size-11 rounded-xl" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-2xl font-bold uppercase leading-none tracking-wide">
                  {team.name}
                </p>
                <p className="mt-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
                  {team.short}
                  {innings && innings.overs ? ` · ${innings.overs} overs · RR ${innings.runRate.toFixed(2)}` : ''}
                </p>
              </div>
              {innings ? (
                <p className="shrink-0 font-display text-4xl font-extrabold leading-none tabular-nums sm:text-5xl">
                  {innings.runs}
                  <span className="mx-0.5 text-2xl text-muted/70">/</span>
                  {innings.wickets}
                </p>
              ) : (
                <p className="shrink-0 text-sm font-semibold text-muted">{isChasing ? 'Yet to bat' : 'Awaiting toss'}</p>
              )}
            </div>
          )
        })}
      </div>

      <footer className="space-y-2 border-t border-border/80 bg-surface-2/40 px-4 py-3.5 sm:px-5">
        {snapshot.state === 'upcoming' ? (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <CalendarClock className="size-4 shrink-0 text-accent" aria-hidden="true" />
            <span className="font-semibold">{formatMatchTime(match.startTime, now) || 'Start time to be confirmed'}</span>
            {match.startTime ? <span className="text-muted">· {timeUntil(match.startTime, now)}</span> : null}
            <span className="text-muted">· {match.matchType ?? 'Format'} fixture</span>
          </p>
        ) : null}
        {snapshot.state === 'live' && chase ? (
          <p className="text-sm font-semibold text-primary">
            {chase.completed
              ? `${chase.chasingTeam} have passed the target of ${chase.target}.`
              : `${chase.chasingTeam} need ${chase.runsNeeded} run${chase.runsNeeded === 1 ? '' : 's'}${
                  chase.ballsRemaining !== null ? ` from ${chase.ballsRemaining} balls` : ''
                } · Target ${chase.target}${
                  chase.requiredRunRate !== null ? ` · Required rate ${chase.requiredRunRate.toFixed(2)}` : ''
                }`}
          </p>
        ) : null}
        <p className="text-sm text-muted text-pretty">{match.statusText || snapshot.statusText}</p>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] uppercase tracking-wide text-muted">
          <span className="rounded-full border border-border px-2 py-0.5 font-semibold">Data type · score snapshot</span>
          <span className="rounded-full border border-border px-2 py-0.5 font-semibold">Source · live feed</span>
          <span>
            {detail.deliveryCount > 0
              ? `${detail.deliveryCount} verified delivery record${detail.deliveryCount === 1 ? '' : 's'} stored`
              : 'No verified deliveries stored - nothing is invented from the snapshot'}
          </span>
        </p>
      </footer>
    </section>
  )
}
