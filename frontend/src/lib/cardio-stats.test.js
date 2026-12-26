import { describe, it, expect } from 'vitest'
import {
  polarizedDistribution,
  sessionLoad,
  recentCardioLoad,
  cardioRecords,
} from './cardio-stats.js'

describe('cardio-stats', () => {
  it('computes polarized intensity distribution', () => {
    const sessions = [
      { zoneSeconds: [600, 1200, 300, 200, 100] }, // low=1800, mod=300, high=300 -> 75/12/13
    ]
    const p = polarizedDistribution(sessions)
    expect(p.totalSec).toBe(2400)
    expect(p.lowPct).toBe(75)
    expect(p.highPct).toBe(13)
    expect(p.modPct).toBe(12)
  })

  it('computes TRIMP-lite load from zoneSeconds or duration fallback', () => {
    expect(sessionLoad({ zoneSeconds: [60, 120, 60, 60, 60] })).toBe(1 + 4 + 3 + 4 + 5)
    expect(sessionLoad({ durationSec: 1800 })).toBe(60)
  })

  it('aggregates recent cardio load inside window', () => {
    const sessions = [
      { d: '2026-12-26', durationSec: 1800 }, // 60 pts
      { d: '2026-12-24', durationSec: 900 },  // 30 pts
      { d: '2026-12-01', durationSec: 3600 }, // outside 7 days
    ]
    const r = recentCardioLoad(sessions, 7, '2026-12-26')
    expect(r.count).toBe(2)
    expect(r.load).toBe(90)
    expect(r.minutes).toBe(45)
  })

  it('computes PRs for run, row, ski, and airbike', () => {
    const sessions = [
      { sport: 'run', distanceM: 5000, durationSec: 1500 }, // 5:00/km, 5k=25:00
      { sport: 'run', distanceM: 10000, durationSec: 3300 },
      { sport: 'row', distanceM: 2000, durationSec: 480 }, // 2:00/500m
      { sport: 'ski', distanceM: 1000, durationSec: 250 },
      { sport: 'airbike', distanceM: 6000, durationSec: 900, calories: 180, avgWatts: 240 },
    ]
    const prs = cardioRecords(sessions)
    expect(prs.run.longestM).toBe(10000)
    expect(prs.run.best1kSec).toBe(300)
    expect(prs.run.best5kSec).toBe(1500)
    expect(prs.row.best2000mSec).toBe(480)
    expect(prs.row.best500mSec).toBe(120)
    expect(prs.ski.best500mSec).toBe(125)
    expect(prs.airbike.maxCalories).toBe(180)
    expect(prs.airbike.maxWatts).toBe(240)
  })
})
