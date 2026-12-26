import { describe, it, expect } from 'vitest'
import {
  allCardioPlans,
  saveCardioPlan,
  toggleCardioWeekday,
  cardioPlansOnWeekday,
  startCardioProgramme,
  activeCardioProgrammeStatus,
} from './cardio-programmes.js'

describe('cardio-programmes', () => {
  it('saves custom cardio plans and merges with starters', () => {
    const S = {}
    const initialCount = allCardioPlans(S).length
    saveCardioPlan(S, {
      id: 'my_run',
      name: 'My 5k Tempo',
      sport: 'run',
      blocks: [{ kind: 'work', durationSec: 1200, targetType: 'zone', targetZone: 3 }],
    })
    expect(allCardioPlans(S)).toHaveLength(initialCount + 1)
    expect(allCardioPlans(S)[0].id).toBe('my_run')
  })

  it('toggles cardio plans on a weekday', () => {
    const S = {}
    toggleCardioWeekday(S, 2, 'starter_run_z2')
    expect(cardioPlansOnWeekday(S, 2)).toHaveLength(1)
    toggleCardioWeekday(S, 2, 'starter_run_z2')
    expect(cardioPlansOnWeekday(S, 2)).toHaveLength(0)
  })

  it('tracks active cardio programme week and deload scaling', () => {
    const S = {}
    startCardioProgramme(S, 'cprog_z2_6w', '2026-12-07')
    const wk1 = activeCardioProgrammeStatus(S, '2026-12-08')
    expect(wk1.week).toBe(1)
    expect(wk1.isDeload).toBe(false)
    expect(wk1.sessions.length).toBeGreaterThan(0)

    // Week 4 (21 days later) is a deload week (scale 0.8)
    const wk4 = activeCardioProgrammeStatus(S, '2026-12-28')
    expect(wk4.week).toBe(4)
    expect(wk4.isDeload).toBe(true)
  })
})
