// Live cardio interval session store (ephemeral UI/clock state, persisted on finish into S.cardioSessions).
import { create } from 'zustand'
import { flattenBlocks } from '../lib/cardio-intervals.js'
import { zoneDistribution } from '../lib/cardio-zones.js'
import { appendGpsFix, downsampleRoute } from '../lib/cardio-gps.js'
import { todayISO } from '../lib/format.ts'

export const useCardioSession = create((set, get) => ({
  session: null,
  bleDisconnect: null,

  setBleDisconnect: fn => set({ bleDisconnect: fn }),

  start: plan => {
    const steps = flattenBlocks(plan?.blocks || [])
    const now = Date.now()
    set({
      session: {
        id: `cs_${now}`,
        planId: plan?.id || null,
        name: plan?.name || 'Cardio session',
        sport: plan?.sport || 'run',
        steps: steps.length ? steps : [{ kind: 'work', durationSec: 0, targetType: 'none', stepIndex: 0, round: 1, totalRounds: 1 }],
        stepIdx: 0,
        startedAt: now,
        stepStartedAt: now,
        pausedAt: null,
        pausedTotalMs: 0,
        laps: [],
        hrSamples: [],
        currentBpm: null,
        bleState: 'disconnected',
        bleDeviceName: null,
        gpsEnabled: false,
        route: [],
        gpsDistanceM: 0,
        elevationGainM: 0,
        open: true,
      },
    })
  },

  setOpen: open => set(s => (s.session ? { session: { ...s.session, open } } : s)),

  setGpsEnabled: on => set(s => (s.session ? { session: { ...s.session, gpsEnabled: !!on } } : s)),

  pushGpsFix: fix => set(s => {
    if (!s.session || s.session.pausedAt || !s.session.gpsEnabled) return s
    const res = appendGpsFix(s.session.route, fix)
    if (!res.accepted) return s
    return {
      session: {
        ...s.session,
        route: res.route,
        gpsDistanceM: s.session.gpsDistanceM + res.addedM,
        elevationGainM: s.session.elevationGainM + res.addedEleM,
      },
    }
  }),

  pause: () => set(s => {
    if (!s.session || s.session.pausedAt) return s
    return { session: { ...s.session, pausedAt: Date.now() } }
  }),

  resume: () => set(s => {
    if (!s.session || !s.session.pausedAt) return s
    const delta = Date.now() - s.session.pausedAt
    return {
      session: {
        ...s.session,
        pausedAt: null,
        pausedTotalMs: s.session.pausedTotalMs + delta,
        stepStartedAt: s.session.stepStartedAt + delta,
      },
    }
  }),

  pushHrSample: (bpm, ts = Date.now()) => set(s => {
    if (!s.session) return s
    const b = Math.round(Number(bpm))
    if (!Number.isFinite(b) || b < 25 || b > 250) return s
    const samples = s.session.hrSamples
    // Keep at most 1 sample per second to avoid bloating state
    const last = samples[samples.length - 1]
    const nextSamples = !last || ts - last[0] >= 900 ? [...samples, [ts, b]] : samples
    return { session: { ...s.session, currentBpm: b, hrSamples: nextSamples } }
  }),

  setBleState: (bleState, bleDeviceName) => set(s => {
    if (!s.session) return s
    return {
      session: {
        ...s.session,
        bleState,
        ...(bleDeviceName !== undefined ? { bleDeviceName } : {}),
      },
    }
  }),

  nextStep: (now = Date.now()) => set(s => {
    const cur = s.session
    if (!cur) return s
    const effectiveNow = cur.pausedAt || now
    const step = cur.steps[cur.stepIdx]
    const stepElapsedSec = Math.max(0, Math.round((effectiveNow - cur.stepStartedAt) / 1000))
    const stepSamples = cur.hrSamples.filter(([t]) => t >= cur.stepStartedAt && t <= effectiveNow)
    const avgHr = stepSamples.length ? Math.round(stepSamples.reduce((a, x) => a + x[1], 0) / stepSamples.length) : null
    const maxHr = stepSamples.length ? Math.max(...stepSamples.map(x => x[1])) : null
    const lap = {
      stepIndex: cur.stepIdx,
      kind: step?.kind || 'work',
      label: step?.label || null,
      plannedSec: step?.durationSec || 0,
      actualSec: stepElapsedSec,
      distanceM: step?.distanceM || 0,
      targetZone: step?.targetZone || null,
      avgHr,
      maxHr,
    }
    const nextIdx = cur.stepIdx + 1
    if (nextIdx >= cur.steps.length) {
      return {
        session: {
          ...cur,
          laps: [...cur.laps, lap],
          pausedAt: cur.pausedAt || now,
          completedSteps: true,
        },
      }
    }
    return {
      session: {
        ...cur,
        laps: [...cur.laps, lap],
        stepIdx: nextIdx,
        stepStartedAt: effectiveNow,
      },
    }
  }),

  buildCompletedRecord: (S, { distanceM = 0, manualAvgHr = null, manualMaxHr = null, calories = null, avgWatts = null, note = '' } = {}) => {
    const cur = get().session
    if (!cur) return null
    const now = cur.pausedAt || Date.now()
    const totalSec = Math.max(1, Math.round((now - cur.startedAt - cur.pausedTotalMs) / 1000))
    const samples = cur.hrSamples
    const avgHr = samples.length
      ? Math.round(samples.reduce((a, x) => a + x[1], 0) / samples.length)
      : (Number(manualAvgHr) > 25 ? Math.round(Number(manualAvgHr)) : null)
    const maxHr = samples.length
      ? Math.max(...samples.map(x => x[1]))
      : (Number(manualMaxHr) > 25 ? Math.round(Number(manualMaxHr)) : null)
    const zoneSeconds = samples.length ? zoneDistribution(samples, S?.cardioProfile) : [0, 0, 0, 0, 0]
    // Compact HR trace sampled ~every 5s (max ~240 points) for full curve display in Stats
    const traceStep = Math.max(1, Math.ceil(samples.length / 180))
    const hrTrace = samples.filter((_, i) => i % traceStep === 0 || i === samples.length - 1).map(([t, b]) => [t, b])
    const finalDistM = Math.max(0, Math.round(Number(distanceM) || cur.gpsDistanceM || 0))
    const route = cur.route.length >= 2 ? downsampleRoute(cur.route, 250) : undefined
    const cal = Number(calories) > 0 ? Math.round(Number(calories)) : null
    const watts = Number(avgWatts) > 0 ? Math.round(Number(avgWatts)) : null
    return {
      id: cur.id,
      d: todayISO(),
      at: cur.startedAt,
      planId: cur.planId,
      name: cur.name,
      sport: cur.sport,
      durationSec: totalSec,
      distanceM: finalDistM,
      ...(cur.elevationGainM > 0 ? { elevationGainM: Math.round(cur.elevationGainM) } : {}),
      ...(cal ? { calories: cal } : {}),
      ...(watts ? { avgWatts: watts } : {}),
      avgHr,
      maxHr,
      zoneSeconds,
      ...(hrTrace.length >= 2 ? { hrTrace } : {}),
      ...(route ? { route } : {}),
      laps: cur.laps,
      ...(note && note.trim() ? { note: note.trim().slice(0, 240) } : {}),
      _ts: Date.now(),
    }
  },

  discard: async () => {
    const fn = get().bleDisconnect
    if (fn) {
      try { await fn() } catch { /* ignore */ }
    }
    set({ session: null, bleDisconnect: null })
  },
}))
