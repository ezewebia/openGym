import { describe, it, expect } from 'vitest'
import {
  estimateFcMax,
  readHrProfile,
  computeZones,
  zoneForBpm,
  targetZoneStatus,
  zoneDistribution,
} from './cardio-zones.js'

describe('cardio-zones', () => {
  it('estimates FCmax from age using Tanaka formula', () => {
    expect(estimateFcMax(30)).toBe(187)
    expect(estimateFcMax(40)).toBe(180)
  })

  it('computes %FCmax zones accurately', () => {
    const zones = computeZones({ fcMax: 200, method: 'max' })
    expect(zones).toHaveLength(5)
    expect(zones[0]).toMatchObject({ z: 1, minBpm: 100, maxBpm: 120 })
    expect(zones[1]).toMatchObject({ z: 2, minBpm: 120, maxBpm: 140 })
    expect(zones[4]).toMatchObject({ z: 5, minBpm: 180, maxBpm: 200 })
  })

  it('computes Karvonen HRR zones accurately', () => {
    // fcMax=200, fcRest=60 -> reserve=140. Z2 = 60..70% -> 144..158
    const zones = computeZones({ fcMax: 200, fcRest: 60, method: 'karvonen' })
    expect(zones[1]).toMatchObject({ z: 2, minBpm: 144, maxBpm: 158 })
  })

  it('classifies BPM into zones and checks target zone status', () => {
    const prof = { fcMax: 200, method: 'max' }
    expect(zoneForBpm(95, prof)).toBeNull()
    expect(zoneForBpm(130, prof)?.z).toBe(2)
    expect(zoneForBpm(195, prof)?.z).toBe(5)

    expect(targetZoneStatus(110, 2, prof)).toBe('below')
    expect(targetZoneStatus(130, 2, prof)).toBe('in')
    expect(targetZoneStatus(155, 2, prof)).toBe('above')
  })

  it('computes time distribution across Z1-Z5 from timestamped samples', () => {
    const prof = { fcMax: 200, method: 'max' }
    const t0 = 1000000
    const samples = [
      [t0, 125],         // Z2 for 5s
      [t0 + 5000, 130],  // Z2 for 5s
      [t0 + 10000, 165], // Z4 for 10s
      [t0 + 20000, 185], // Z5 for 1s (last sample)
    ]
    const dist = zoneDistribution(samples, prof)
    expect(dist).toEqual([0, 10, 0, 10, 1])
  })

  it('sanitizes invalid profile values', () => {
    const p = readHrProfile({ fcMax: 999, fcRest: 5, method: 'unknown' })
    expect(p.fcMax).toBe(230)
    expect(p.fcRest).toBe(30)
    expect(p.method).toBe('max')
  })
})
