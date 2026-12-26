import { describe, it, expect } from 'vitest'
import { createZoneAlertState, evaluateZoneAlert } from './cardio-alerts.js'

const prof = { fcMax: 200, method: 'max' } // Z2 = 120..140

describe('cardio-alerts', () => {
  it('stays silent inside the target zone', () => {
    const s0 = createZoneAlertState()
    const r = evaluateZoneAlert(s0, { bpm: 130, targetZone: 2, profile: prof, now: 1000 })
    expect(r.alert).toBeNull()
    expect(r.state.outSince).toBeNull()
  })

  it('triggers an alert only after holdMs and respects cooldownMs', () => {
    let st = createZoneAlertState()
    // Exit high at t=0
    let r = evaluateZoneAlert(st, { bpm: 160, targetZone: 2, profile: prof, now: 0 })
    expect(r.alert).toBeNull()
    st = r.state

    // Still under 15s hold
    r = evaluateZoneAlert(st, { bpm: 162, targetZone: 2, profile: prof, now: 10000 })
    expect(r.alert).toBeNull()
    st = r.state

    // Reached 15s hold -> alert 'above'
    r = evaluateZoneAlert(st, { bpm: 165, targetZone: 2, profile: prof, now: 15000 })
    expect(r.alert).toBe('above')
    st = r.state

    // Cooldown prevents immediate re-alert at 30s (only 15s since alert)
    r = evaluateZoneAlert(st, { bpm: 165, targetZone: 2, profile: prof, now: 31000 })
    expect(r.alert).toBeNull()
    st = r.state

    // After cooldown + hold -> alerts again
    r = evaluateZoneAlert(st, { bpm: 165, targetZone: 2, profile: prof, now: 46000 })
    expect(r.alert).toBe('above')
  })

  it('resets when disabled or returning to zone', () => {
    let st = evaluateZoneAlert(createZoneAlertState(), { bpm: 105, targetZone: 2, profile: prof, now: 0 }).state
    expect(st.outDir).toBe('below')
    const r = evaluateZoneAlert(st, { bpm: 105, targetZone: 2, profile: prof, now: 20000, enabled: false })
    expect(r.alert).toBeNull()
    expect(r.state.outDir).toBeNull()
  })
})
