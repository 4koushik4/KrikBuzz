import { describe, expect, it } from 'vitest'
import { DEMO_MATCH, DEMO_MATCH_ID, DemoSimulator, localDemoSummary } from './demo-sim'

describe('DemoSimulator', () => {
  it('starts the permanent demo match live and ready for the first delivery', () => {
    const snapshot = new DemoSimulator().snapshot()
    expect(snapshot.kind).toBe('demo')
    expect(snapshot.match.id).toBe(DEMO_MATCH_ID)
    expect(snapshot.match.status).toBe('live')
    expect(snapshot.match.name).toBe(DEMO_MATCH.name)
    expect(snapshot.match.teamAShort).toBe('MM')
    expect(snapshot.match.teamBShort).toBe('CC')
    expect(snapshot.match.squads.A).toHaveLength(11)
    expect(snapshot.match.squads.B).toHaveLength(11)
    expect(snapshot.progress.innings).toBe(1)
    expect(snapshot.progress.runs).toBe(0)
    expect(snapshot.predictionWindow.openOver).toBe(0)
    expect(snapshot.lastSeq).toBe(0)
    expect(snapshot.recentBalls).toEqual([])
  })

  it('bowls deliveries with commentary and a non-decreasing sequence', () => {
    const sim = new DemoSimulator()
    sim.bowl()
    const first = sim.snapshot()
    expect(first.lastSeq).toBe(1)
    expect(first.commentary).toHaveLength(1)
    expect(first.commentary[0].commentary).toBeTruthy()
    expect(first.recentBalls).toHaveLength(1)
    expect(first.scorecard.batting.some((row) => row.status === 'batting')).toBe(true)

    sim.bowl()
    const second = sim.snapshot()
    expect(second.lastSeq).toBe(2)
    expect(second.commentary).toHaveLength(2)
    // Newest delivery first.
    expect(second.commentary[0].seq).toBe(2)
  })

  it('rolls through both innings and starts a fresh cycle so the demo never goes dark', () => {
    const sim = new DemoSimulator()
    let sawSecondInnings = false
    let reachedCycleTwo = false
    for (let i = 0; i < 400; i += 1) {
      sim.bowl()
      const snapshot = sim.snapshot()
      if (snapshot.progress.innings === 2) sawSecondInnings = true
      if (snapshot.match.currentCycle >= 2) {
        reachedCycleTwo = true
        break
      }
    }
    expect(sawSecondInnings).toBe(true)
    expect(reachedCycleTwo).toBe(true)
    const next = sim.snapshot()
    expect(next.match.currentCycle).toBe(2)
    expect(next.progress.innings).toBe(1)
    expect(next.summaries.length).toBeGreaterThanOrEqual(2)
  })

  it('exposes a ready-to-render match summary without any network call', () => {
    const summary = localDemoSummary()
    expect(summary.kind).toBe('demo')
    expect(summary.id).toBe('demo')
    expect(summary.status).toBe('live')
    expect(summary.teamA).toBe('Mumbai Mavericks')
    expect(summary.teamB).toBe('Chennai Chargers')
    expect(summary.totalOvers).toBe(6)
    expect(summary.battingTeam.name).toBe('Mumbai Mavericks')
  })
})
