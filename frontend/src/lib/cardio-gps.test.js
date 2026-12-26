import { describe, it, expect } from 'vitest'
import { haversineM, appendGpsFix, routeMetrics, downsampleRoute } from './cardio-gps.js'

describe('cardio-gps', () => {
  it('computes Haversine distance accurately', () => {
    // ~111.19 m per 0.001 degree of latitude
    const d = haversineM(48.8566, 2.3522, 48.8576, 2.3522)
    expect(d).toBeGreaterThan(105)
    expect(d).toBeLessThan(120)
  })

  it('filters low-accuracy and tiny jitter fixes', () => {
    const r1 = appendGpsFix([], { lat: 48.8566, lon: 2.3522, accuracy: 10, ele: 35 })
    expect(r1.accepted).toBe(true)

    const badAcc = appendGpsFix(r1.route, { lat: 48.8576, lon: 2.3522, accuracy: 60 })
    expect(badAcc.accepted).toBe(false)

    const jitter = appendGpsFix(r1.route, { lat: 48.856601, lon: 2.352201, accuracy: 8 })
    expect(jitter.accepted).toBe(false)

    const good = appendGpsFix(r1.route, { lat: 48.8576, lon: 2.3522, accuracy: 8, ele: 40 })
    expect(good.accepted).toBe(true)
    expect(good.addedM).toBeGreaterThan(100)
    expect(good.addedEleM).toBe(5)
  })

  it('computes route metrics and downsamples long routes', () => {
    const route = [
      [48.8566, 2.3522, 30],
      [48.8576, 2.3522, 38],
      [48.8586, 2.3522, 35],
    ]
    const m = routeMetrics(route)
    expect(m.distanceM).toBeGreaterThan(210)
    expect(m.elevationGainM).toBe(8)

    const big = Array.from({ length: 500 }, (_, i) => [48.85 + i * 0.0001, 2.35])
    const ds = downsampleRoute(big, 100)
    expect(ds.length).toBe(100)
    expect(ds[ds.length - 1]).toEqual(big[big.length - 1])
  })
})
