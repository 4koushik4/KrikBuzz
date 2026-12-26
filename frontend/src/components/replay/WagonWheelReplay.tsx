import { useEffect, useMemo, useRef, useState } from 'react'
import { Box, Compass, Maximize2, Minimize2, PieChart, Play, Share2 } from 'lucide-react'
import { cn } from '../../lib/utils'
import {
  SHOT_COLORS,
  WAGON_ZONES,
  summarizeShots,
  type PitchLength,
  type ReplayShot,
  type ShotRuns,
} from './shot-data'
import { createCricketStadiumScene, type CameraPreset, type StadiumSceneController } from './stadium3d'

type ViewMode = '3d' | '2d'
type SubTab = 'live' | 'players' | 'pitch' | 'compare'
type RunFilter = 'all' | ShotRuns

const SPEED_OPTIONS = [0.5, 1, 1.5, 2]
const RUN_FILTERS: RunFilter[] = ['all', 6, 4, 3, 2, 1]
const CAMERA_OPTIONS: Array<{ id: CameraPreset; label: string }> = [
  { id: 'side', label: 'Side view' },
  { id: 'bowler', label: 'Bowler view' },
  { id: 'overhead', label: 'Overhead view' },
]

function PitchMapView({ shots }: { shots: ReplayShot[] }) {
  const bands: Array<{ key: PitchLength; label: string; y: number; h: number }> = [
    { key: 'yorker', label: 'Yorker', y: 20, h: 42 },
    { key: 'full', label: 'Full', y: 62, h: 58 },
    { key: 'good', label: 'Good', y: 120, h: 72 },
    { key: 'short', label: 'Short', y: 192, h: 88 },
  ]
  const yForLength = (length: PitchLength, seedIdx: number) => {
    const band = bands.find((b) => b.key === length) ?? bands[2]
    return band.y + band.h * (0.25 + ((seedIdx * 37) % 50) / 100)
  }

  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-border bg-[#f2f7f3] p-4">
      <svg viewBox="0 0 240 300" className="h-[260px] w-full max-w-[260px]" role="img" aria-label="Pitch length and line map">
        <rect x="44" y="10" width="152" height="280" rx="14" fill="#e5d6ba" stroke="#c8b896" strokeWidth="2" />
        {/* Stumps */}
        <g fill="#1c2420">
          <rect x="108" y="16" width="3" height="10" rx="1" />
          <rect x="118.5" y="16" width="3" height="10" rx="1" />
          <rect x="129" y="16" width="3" height="10" rx="1" />
          <rect x="108" y="274" width="3" height="10" rx="1" />
          <rect x="118.5" y="274" width="3" height="10" rx="1" />
          <rect x="129" y="274" width="3" height="10" rx="1" />
        </g>
        {bands.map((band) => (
          <g key={band.key}>
            <line x1="44" y1={band.y} x2="196" y2={band.y} stroke="#ffffff" strokeDasharray="4 4" strokeWidth="1" opacity="0.85" />
            <text x="12" y={band.y + band.h / 2} fontSize="10" fill="#51635a" dominantBaseline="middle" fontWeight="600">
              {band.label}
            </text>
          </g>
        ))}
        {shots.map((shot, idx) => {
          const cx = 120 + shot.pitchLine * 54
          const cy = yForLength(shot.pitchLength, idx)
          return (
            <circle
              key={shot.id}
              cx={cx}
              cy={cy}
              r={shot.runs >= 4 ? 5.5 : 4}
              fill={SHOT_COLORS[shot.runs].hex}
              stroke="#ffffff"
              strokeWidth="1.2"
              opacity="0.92"
            >
              <title>{`${shot.batter}: ${shot.runs} run(s) (${shot.pitchLength})`}</title>
            </circle>
          )
        })}
      </svg>
      {shots.length === 0 ? (
        <p className="mt-2 text-xs text-muted">Pitch bounce spots appear as shots are logged.</p>
      ) : null}
    </div>
  )
}

function WagonWheel2D({ shots, showZones }: { shots: ReplayShot[]; showZones: boolean }) {
  const cx = 160
  const cy = 160
  const r = 136
  const zonePalette = ['#00e676', '#38bdf8', '#fbbf24', '#f97316', '#a855f7', '#ec4899', '#14b8a6', '#22c55e']

  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-border bg-[#f2f7f3] p-4">
      <svg viewBox="0 0 320 320" className="h-[280px] w-full max-w-[320px]" role="img" aria-label="2D wagon wheel shot map">
        <circle cx={cx} cy={cy} r={r} fill="#2d6a3e" stroke="#ffffff" strokeWidth="4" />
        <circle cx={cx} cy={cy} r={r * 0.45} fill="none" stroke="rgba(255,255,255,0.65)" strokeWidth="1.5" strokeDasharray="5 4" />
        {showZones
          ? WAGON_ZONES.map((zone, idx) => {
              const a0 = zone.startAngle - Math.PI / 2
              const a1 = zone.endAngle - Math.PI / 2
              const x0 = cx + Math.cos(a0) * r
              const y0 = cy + Math.sin(a0) * r
              const x1 = cx + Math.cos(a1) * r
              const y1 = cy + Math.sin(a1) * r
              const lx = cx + Math.cos((a0 + a1) / 2) * (r * 0.72)
              const ly = cy + Math.sin((a0 + a1) / 2) * (r * 0.72)
              return (
                <g key={zone.name}>
                  <path
                    d={`M ${cx} ${cy} L ${x0} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y1} Z`}
                    fill={zonePalette[idx % zonePalette.length]}
                    fillOpacity="0.16"
                    stroke="rgba(255,255,255,0.22)"
                    strokeWidth="1"
                  />
                  <text x={lx} y={ly} fill="#ffffff" fontSize="9" fontWeight="700" textAnchor="middle" dominantBaseline="middle">
                    {zone.name}
                  </text>
                </g>
              )
            })
          : null}
        <rect x={cx - 4} y={cy - 18} width="8" height="36" rx="2" fill="#e5d6ba" />
        {shots.map((shot) => {
          const dist = Math.min(r + 4, r * shot.distance)
          const ex = cx + Math.sin(shot.angle) * dist
          const ey = cy - Math.cos(shot.angle) * dist
          return (
            <g key={shot.id}>
              <line x1={cx} y1={cy} x2={ex} y2={ey} stroke={SHOT_COLORS[shot.runs].hex} strokeWidth={shot.runs >= 4 ? 2.6 : 1.6} opacity="0.88" />
              <circle cx={ex} cy={ey} r={shot.runs === 6 ? 4.5 : shot.runs === 4 ? 4 : 2.8} fill={SHOT_COLORS[shot.runs].hex} stroke="#ffffff" strokeWidth="0.9" />
            </g>
          )
        })}
      </svg>
    </div>
  )
}

function CompareView({ shots }: { shots: ReplayShot[] }) {
  const byBatter = useMemo(() => {
    const map = new Map<string, { batter: string; shots: number; runs: number; fours: number; sixes: number }>()
    for (const s of shots) {
      const entry = map.get(s.batter) ?? { batter: s.batter, shots: 0, runs: 0, fours: 0, sixes: 0 }
      entry.shots += 1
      entry.runs += s.runs
      if (s.runs === 4) entry.fours += 1
      if (s.runs === 6) entry.sixes += 1
      map.set(s.batter, entry)
    }
    return Array.from(map.values()).sort((a, b) => b.runs - a.runs).slice(0, 6)
  }, [shots])

  if (byBatter.length === 0) {
    return (
      <div className="flex h-[240px] items-center justify-center rounded-2xl border border-border bg-surface-2/40 p-4 text-center text-xs text-muted">
        Batter comparisons unlock as soon as scoring shots arrive.
      </div>
    )
  }

  return (
    <div className="grid gap-2.5 rounded-2xl border border-border bg-surface-2/35 p-4 sm:grid-cols-2">
      {byBatter.map((row) => (
        <div key={row.batter} className="rounded-xl border border-border bg-surface p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="min-w-0 truncate text-sm font-bold text-foreground">{row.batter}</p>
            <span className="shrink-0 font-display text-xl font-extrabold text-primary tabular-nums">{row.runs}r</span>
          </div>
          <p className="mt-1 text-xs text-muted tabular-nums">
            {row.shots} shots · {row.fours} fours · {row.sixes} sixes
          </p>
        </div>
      ))}
    </div>
  )
}

/**
 * Interactive Wagon Wheel • 3D Live Replay widget powered by Three.js.
 * Mirrors the stadium replay experience with camera presets, shot filters,
 * zones overlay, 2D map toggle, pitch bounce map, player filter, and PNG export.
 */
export function WagonWheelReplay({ shots, matchLabel }: { shots: ReplayShot[]; matchLabel?: string }) {
  const [viewMode, setViewMode] = useState<ViewMode>('3d')
  const [subTab, setSubTab] = useState<SubTab>('live')
  const [filter, setFilter] = useState<RunFilter>('all')
  const [selectedBatter, setSelectedBatter] = useState<string>('all')
  const [zones, setZones] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('side')
  const [expanded, setExpanded] = useState(false)
  const [shareNote, setShareNote] = useState<string | null>(null)

  const mountRef = useRef<HTMLDivElement>(null)
  const controllerRef = useRef<StadiumSceneController | null>(null)
  const prevCountRef = useRef<number>(0)

  const batters = useMemo(() => {
    const names = Array.from(new Set(shots.map((shot) => shot.batter)))
    return names
  }, [shots])

  const playerFiltered = useMemo(
    () => (subTab === 'players' && selectedBatter !== 'all' ? shots.filter((s) => s.batter === selectedBatter) : shots),
    [shots, subTab, selectedBatter],
  )

  const { counts, total } = useMemo(() => summarizeShots(playerFiltered), [playerFiltered])

  const visibleShots = useMemo(
    () => (filter === 'all' ? playerFiltered : playerFiltered.filter((s) => s.runs === filter)),
    [playerFiltered, filter],
  )

  const latestShot = visibleShots.length > 0 ? visibleShots[visibleShots.length - 1] : null

  // Mount Three.js stadium when 3D view is active.
  useEffect(() => {
    if (viewMode !== '3d' || subTab === 'pitch' || subTab === 'compare') return
    const el = mountRef.current
    if (!el) return
    const controller = createCricketStadiumScene(el)
    controllerRef.current = controller
    controller.setZonesVisible(zones)
    controller.setSpeed(speed)
    controller.setCameraPreset(cameraPreset)
    controller.setShots(visibleShots, visibleShots.length > 0)
    prevCountRef.current = visibleShots.length

    return () => {
      controller.dispose()
      controllerRef.current = null
    }
    // Only recreate WebGL context when switching into/out of 3D mode or subTab.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, subTab])

  useEffect(() => {
    const controller = controllerRef.current
    if (!controller) return
    const grew = visibleShots.length > prevCountRef.current
    prevCountRef.current = visibleShots.length
    controller.setShots(visibleShots, grew)
  }, [visibleShots])

  useEffect(() => {
    controllerRef.current?.setZonesVisible(zones)
  }, [zones])

  useEffect(() => {
    controllerRef.current?.setSpeed(speed)
  }, [speed])

  useEffect(() => {
    controllerRef.current?.setCameraPreset(cameraPreset)
  }, [cameraPreset])

  function handleSharePng() {
    const controller = controllerRef.current
    if (!controller) {
      setShareNote('Switch to 3D Replay to export a snapshot.')
      window.setTimeout(() => setShareNote(null), 2200)
      return
    }
    try {
      const dataUrl = controller.exportPng()
      const link = document.createElement('a')
      link.download = `krikbuzz-wagon-wheel-${(matchLabel || 'live').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`
      link.href = dataUrl
      link.click()
      setShareNote('PNG saved!')
      window.setTimeout(() => setShareNote(null), 2000)
    } catch {
      setShareNote('Export unavailable on this device.')
      window.setTimeout(() => setShareNote(null), 2200)
    }
  }

  return (
    <section
      aria-label="Wagon Wheel 3D Live Replay"
      className={cn(
        'panel min-w-0 max-w-full overflow-hidden p-4 sm:p-5',
        expanded && 'fixed inset-2 z-[60] flex flex-col overflow-y-auto shadow-2xl sm:inset-6',
      )}
    >
      {/* Title + compact shot summary */}
      <header className="space-y-1.5">
        <h2 className="font-display text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
          Wagon Wheel <span className="text-primary">•</span> 3D Live Replay
        </h2>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-foreground/85 tabular-nums">
          {([6, 4, 3, 2, 1] as ShotRuns[]).map((run) => (
            <span key={run} className="inline-flex items-center gap-1.5">
              <span className={cn('size-2 rounded-full', SHOT_COLORS[run].dotClass)} aria-hidden="true" />
              <span>
                {run}s: {counts[run]}
              </span>
            </span>
          ))}
          <span className="text-muted">• {total} {total === 1 ? 'shot' : 'shots'}</span>
        </div>
      </header>

      {/* Primary toggle: 3D Replay / 2D Map + expand */}
      <div className="mt-3.5 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-xl border border-border bg-surface-2/80 p-0.5" role="group" aria-label="Display mode">
          <button
            type="button"
            onClick={() => setViewMode('3d')}
            aria-pressed={viewMode === '3d'}
            className={cn(
              'inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-bold transition-colors',
              viewMode === '3d' ? 'bg-primary text-primary-foreground shadow-xs' : 'text-muted hover:text-foreground',
            )}
          >
            <Box className="size-3.5" aria-hidden="true" />
            3D Replay
          </button>
          <button
            type="button"
            onClick={() => setViewMode('2d')}
            aria-pressed={viewMode === '2d'}
            className={cn(
              'inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-bold transition-colors',
              viewMode === '2d' ? 'bg-primary text-primary-foreground shadow-xs' : 'text-muted hover:text-foreground',
            )}
          >
            <Compass className="size-3.5" aria-hidden="true" />
            2D Map
          </button>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-label={expanded ? 'Exit fullscreen replay' : 'Expand replay fullscreen'}
          className="inline-flex size-10 items-center justify-center rounded-xl border border-primary/40 bg-primary/10 text-primary transition-colors hover:bg-primary hover:text-primary-foreground"
        >
          {expanded ? <Minimize2 className="size-4" aria-hidden="true" /> : <Maximize2 className="size-4" aria-hidden="true" />}
        </button>
      </div>

      {/* Sub-tabs: Live | Players | Pitch Map | Compare */}
      <div className="mt-3 flex flex-nowrap gap-1 overflow-x-auto rounded-xl border border-border bg-surface-2/80 p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {(
          [
            { id: 'live', label: 'Live' },
            { id: 'players', label: 'Players' },
            { id: 'pitch', label: 'Pitch Map' },
            { id: 'compare', label: 'Compare' },
          ] as Array<{ id: SubTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            aria-pressed={subTab === tab.id}
            className={cn(
              'min-h-8 shrink-0 whitespace-nowrap rounded-lg px-3 text-xs font-bold transition-colors',
              subTab === tab.id ? 'bg-foreground text-surface' : 'text-muted hover:text-foreground',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Utility controls: Zones | Speed | Share PNG | Replay */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setZones((z) => !z)}
          aria-pressed={zones}
          className={cn(
            'inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors',
            zones ? 'border-primary bg-primary/12 text-primary' : 'border-border bg-surface text-foreground hover:border-primary/50',
          )}
        >
          <PieChart className="size-3.5" aria-hidden="true" />
          Zones
        </button>

        <label className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-2.5 text-xs font-bold text-foreground">
          <span className="sr-only">Replay speed</span>
          <select
            value={speed}
            onChange={(event) => setSpeed(Number(event.target.value))}
            className="bg-transparent text-xs font-bold focus:outline-none"
          >
            {SPEED_OPTIONS.map((value) => (
              <option key={value} value={value}>
                {value}×
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          onClick={handleSharePng}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-bold text-foreground transition-colors hover:border-primary/50"
        >
          <Share2 className="size-3.5" aria-hidden="true" />
          Share PNG
        </button>

        {viewMode === '3d' && subTab !== 'pitch' && subTab !== 'compare' && visibleShots.length > 0 ? (
          <button
            type="button"
            onClick={() => controllerRef.current?.replayLatest()}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-primary/40 bg-primary/10 px-3 text-xs font-bold text-primary transition-colors hover:bg-primary hover:text-primary-foreground"
          >
            <Play className="size-3.5" aria-hidden="true" />
            Replay ball
          </button>
        ) : null}

        {shareNote ? <span className="text-xs font-semibold text-primary">{shareNote}</span> : null}
      </div>

      {/* Batter picker when Players tab is active */}
      {subTab === 'players' && batters.length > 0 ? (
        <div className="mt-3 flex flex-nowrap gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <button
            type="button"
            onClick={() => setSelectedBatter('all')}
            className={cn(
              'shrink-0 rounded-full border px-3 py-1 text-xs font-semibold',
              selectedBatter === 'all' ? 'border-foreground bg-foreground text-surface' : 'border-border bg-surface text-muted',
            )}
          >
            All batters
          </button>
          {batters.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => setSelectedBatter(name)}
              className={cn(
                'shrink-0 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold',
                selectedBatter === name ? 'border-primary bg-primary/12 text-primary' : 'border-border bg-surface text-foreground',
              )}
            >
              {name}
            </button>
          ))}
        </div>
      ) : null}

      {/* Outcome filter chips: All | 6s | 4s | 3s | 2s | 1s */}
      {subTab !== 'compare' ? (
        <div className="mt-3 flex flex-nowrap gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {RUN_FILTERS.map((key) => {
            const active = filter === key
            const count = key === 'all' ? total : counts[key]
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(key)}
                className={cn(
                  'inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-bold tabular-nums transition-colors',
                  active
                    ? 'border-foreground bg-foreground text-surface'
                    : 'border-border bg-surface text-foreground hover:border-primary/45',
                )}
              >
                {key !== 'all' ? (
                  <span className={cn('size-2 rounded-full', SHOT_COLORS[key].dotClass)} aria-hidden="true" />
                ) : null}
                <span>{key === 'all' ? 'All' : SHOT_COLORS[key].label}</span>
                <span className={cn('text-[11px]', active ? 'text-surface/75' : 'text-muted')}>{count}</span>
              </button>
            )
          })}
        </div>
      ) : null}

      {/* Camera angle buttons (3D mode only) */}
      {viewMode === '3d' && subTab !== 'pitch' && subTab !== 'compare' ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {CAMERA_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={cameraPreset === option.id}
              onClick={() => setCameraPreset(option.id)}
              className={cn(
                'min-h-8 rounded-lg border px-2.5 text-xs font-bold transition-colors',
                cameraPreset === option.id
                  ? 'border-foreground bg-foreground text-surface'
                  : 'border-border bg-surface text-muted hover:text-foreground',
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      ) : null}

      {/* Viewport */}
      <div className={cn('relative mt-3 overflow-hidden rounded-2xl border border-border bg-[#f3f8f4]', expanded && 'flex-1')}>
        {subTab === 'pitch' ? (
          <PitchMapView shots={visibleShots} />
        ) : subTab === 'compare' ? (
          <CompareView shots={shots} />
        ) : viewMode === '2d' ? (
          <WagonWheel2D shots={visibleShots} showZones={zones} />
        ) : (
          <>
            <span className="pointer-events-none absolute right-2.5 top-2.5 z-10 rounded-md border border-border bg-surface/95 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted">
              Illustrative Path
            </span>
            <div
              ref={mountRef}
              className={cn('w-full touch-none', expanded ? 'h-[62dvh] min-h-[340px]' : 'h-[310px] sm:h-[360px]')}
              aria-label="Interactive 3D cricket stadium wagon wheel"
            />
          </>
        )}
      </div>

      {/* Latest shot caption */}
      {latestShot && subTab !== 'compare' ? (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-surface-2/50 px-3 py-2 text-xs">
          <p className="min-w-0 truncate text-foreground">
            <span className="font-bold text-primary">Ov {latestShot.overLabel}</span> ·{' '}
            <span className="font-semibold">{latestShot.batter}</span> — {latestShot.runs}{' '}
            {latestShot.runs === 1 ? 'run' : 'runs'} to <span className="font-semibold">{latestShot.zoneName}</span>
          </p>
          <span
            className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-extrabold text-white"
            style={{ backgroundColor: SHOT_COLORS[latestShot.runs].hex }}
          >
            {latestShot.runs}
          </span>
        </div>
      ) : null}
    </section>
  )
}
