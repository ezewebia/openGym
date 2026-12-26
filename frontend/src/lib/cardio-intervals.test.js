import { describe, it, expect } from 'vitest'
import {
  fmtDuration,
  speedKmhFrom,
  paceSecKmFromSpeed,
  paceSec500mFromSpeed,
  fmtPaceForSport,
  flattenBlocks,
  plannedTotals,
  STARTER_CARDIO_PLANS,
  summarizeCardioSession,
} from './cardio-intervals.js'

describe('cardio-intervals', () => {
  it('formats durations and computes pace/speed for run, row, airbike', () => {
    expect(fmtDuration(65)).toBe('1:05')
    expect(fmtDuration(3661)).toBe('1:01:01')
    expect(speedKmhFrom(5000, 1500)).toBe(12) // 5km in 25min = 12 km/h
    expect(paceSecKmFromSpeed(12)).toBe(300) // 5:00 /km
    expect(paceSec500mFromSpeed(12)).toBe(150) // 2:30 /500m
    expect(fmtPaceForSport(12, 'run')).toBe('5:00 /km')
    expect(fmtPaceForSport(12, 'row')).toBe('2:30 /500m')
    expect(fmtPaceForSport(12, 'ski')).toBe('2:30 /500m')
    expect(fmtPaceForSport(25, 'airbike')).toBe('25.0 km/h')
  })

  it('flattens repeat blocks into linear steps with round numbers', () => {
    const blocks = [
      { kind: 'warmup', durationSec: 300, targetType: 'zone', targetZone: 1 },
      {
        kind: 'repeat',
        count: 3,
        steps: [
          { kind: 'work', durationSec: 30, targetType: 'zone', targetZone: 5 },
          { kind: 'rest', durationSec: 30, targetType: 'zone', targetZone: 2 },
        ],
      },
      { kind: 'cooldown', durationSec: 180, targetType: 'zone', targetZone: 1 },
    ]
    const flat = flattenBlocks(blocks)
    expect(flat).toHaveLength(1 + 6 + 1)
    expect(flat[1]).toMatchObject({ kind: 'work', round: 1, totalRounds: 3 })
    expect(flat[5]).toMatchObject({ kind: 'work', round: 3, totalRounds: 3 })
    expect(plannedTotals(blocks)).toEqual({ steps: 8, totalSec: 660, totalDistanceM: 0 })
  })

  it('provides valid starter plans for run, airbike, row, and ski', () => {
    const sports = new Set(STARTER_CARDIO_PLANS.map(p => p.sport))
    expect(sports.has('run')).toBe(true)
    expect(sports.has('airbike')).toBe(true)
    expect(sports.has('row')).toBe(true)
    expect(sports.has('ski')).toBe(true)
    for (const p of STARTER_CARDIO_PLANS) {
      expect(plannedTotals(p.blocks).steps).toBeGreaterThan(0)
    }
  })

  it('summarizes a completed cardio session', () => {
    const sum = summarizeCardioSession({ durationSec: 1200, distanceM: 4000 })
    expect(sum.avgSpeedKmh).toBe(12)
    expect(sum.avgPaceSecKm).toBe(300)
    expect(sum.avgPaceSec500m).toBe(150)
  })
})
