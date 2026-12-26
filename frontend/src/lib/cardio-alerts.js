// Zone-exit alert evaluator with hysteresis and cooldown to avoid spamming audio/haptic cues.
// Pure helper, no UI or store dependencies.
import { targetZoneStatus } from './cardio-zones.js'

export const DEFAULT_HOLD_MS = 15000
export const DEFAULT_COOLDOWN_MS = 30000

/**
 * Create a fresh alert state tracker for a live cardio session.
 */
export function createZoneAlertState() {
  return {
    outSince: null,
    outDir: null,
    lastAlertAt: null,
  }
}

/**
 * Evaluate the current BPM against a target zone (1..5).
 * Returns `{ state, alert: 'below' | 'above' | null }`.
 */
export function evaluateZoneAlert(
  state,
  { bpm, targetZone, profile, now = Date.now(), enabled = true, holdMs = DEFAULT_HOLD_MS, cooldownMs = DEFAULT_COOLDOWN_MS }
) {
  const prev = state || createZoneAlertState()
  if (!enabled || !targetZone) {
    return { state: { ...prev, outSince: null, outDir: null }, alert: null }
  }
  const status = targetZoneStatus(bpm, targetZone, profile)
  if (!status || status === 'in') {
    return { state: { ...prev, outSince: null, outDir: null }, alert: null }
  }
  // Direction changed or just exited zone
  if (prev.outDir !== status || prev.outSince == null) {
    return { state: { ...prev, outSince: now, outDir: status }, alert: null }
  }
  const heldMs = now - prev.outSince
  const cooldownOk = prev.lastAlertAt == null || now - prev.lastAlertAt >= cooldownMs
  if (heldMs >= holdMs && cooldownOk) {
    return {
      state: { outSince: now, outDir: status, lastAlertAt: now },
      alert: status,
    }
  }
  return { state: prev, alert: null }
}
