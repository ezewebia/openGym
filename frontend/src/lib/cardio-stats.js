// Cardio analytics: personal records (PRs), polarized intensity distribution, and weekly load (TRIMP-lite).
// Pure helpers, no UI or store dependencies.
import { speedKmhFrom, paceSecKmFrom, paceSec500mFrom } from './cardio-intervals.js'

/**
 * Compute polarized intensity distribution from cardio sessions:
 * `{ lowSec, modSec, highSec, totalSec, lowPct, modPct, highPct }`
 * Low = Z1+Z2, Moderate = Z3, High = Z4+Z5.
 */
export function polarizedDistribution(sessions) {
  let lowSec = 0
  let modSec = 0
  let highSec = 0
  for (const s of Array.isArray(sessions) ? sessions : []) {
    const z = Array.isArray(s?.zoneSeconds) ? s.zoneSeconds : null
    if (!z || z.length < 5) continue
    lowSec += (Number(z[0]) || 0) + (Number(z[1]) || 0)
    modSec += Number(z[2]) || 0
    highSec += (Number(z[3]) || 0) + (Number(z[4]) || 0)
  }
  const totalSec = lowSec + modSec + highSec
  if (totalSec <= 0) {
    return { lowSec: 0, modSec: 0, highSec: 0, totalSec: 0, lowPct: 0, modPct: 0, highPct: 0 }
  }
  const lowPct = Math.round((lowSec / totalSec) * 100)
  const highPct = Math.round((highSec / totalSec) * 100)
  const modPct = Math.max(0, 100 - lowPct - highPct)
  return { lowSec, modSec, highSec, totalSec, lowPct, modPct, highPct }
}

/**
 * Simple TRIMP-lite cardio load score for one session.
 * Uses zone minutes weighted 1..5 when HR zone data exists, otherwise estimates from duration (2 pts/min).
 */
export function sessionLoad(session) {
  if (!session || typeof session !== 'object') return 0
  const z = Array.isArray(session.zoneSeconds) ? session.zoneSeconds : null
  if (z && z.length >= 5) {
    const totalZ = z.reduce((a, v) => a + (Number(v) || 0), 0)
    if (totalZ > 0) {
      let score = 0
      for (let i = 0; i < 5; i++) {
        score += ((Number(z[i]) || 0) / 60) * (i + 1)
      }
      return Math.round(score)
    }
  }
  const min = Math.max(0, (Number(session.durationSec) || 0) / 60)
  return Math.round(min * 2)
}

/**
 * Sum cardio load for sessions within the last `days` days relative to `todayISO`.
 */
export function recentCardioLoad(sessions, days = 7, todayIso = new Date().toISOString().slice(0, 10)) {
  const end = new Date(todayIso + 'T23:59:59').getTime()
  const start = end - Math.max(1, days) * 86400000
  let total = 0
  let count = 0
  let minutes = 0
  for (const s of Array.isArray(sessions) ? sessions : []) {
    if (!s || !s.d) continue
    const t = new Date(s.d + 'T12:00:00').getTime()
    if (t >= start && t <= end) {
      total += sessionLoad(s)
      minutes += Math.round((Number(s.durationSec) || 0) / 60)
      count++
    }
  }
  return { load: total, count, minutes }
}

/**
 * Compute cardio Personal Records across all sessions for Run, Rowing, SkiErg, and Airbike.
 */
export function cardioRecords(sessions) {
  const list = Array.isArray(sessions) ? sessions : []
  const bestRun = { longestM: 0, best1kSec: 0, best5kSec: 0, best10kSec: 0, bestSpeedKmh: 0 }
  const bestRow = { longestM: 0, best500mSec: 0, best2000mSec: 0, bestSpeedKmh: 0 }
  const bestSki = { longestM: 0, best500mSec: 0, best2000mSec: 0, bestSpeedKmh: 0 }
  const bestAirbike = { longestM: 0, maxCalories: 0, maxWatts: 0, bestSpeedKmh: 0 }

  for (const s of list) {
    if (!s) continue
    const dist = Math.max(0, Number(s.distanceM) || 0)
    const dur = Math.max(0, Number(s.durationSec) || 0)
    const speed = speedKmhFrom(dist, dur)
    const cal = Math.max(0, Number(s.calories) || 0)
    const watts = Math.max(0, Number(s.avgWatts) || 0)

    if (s.sport === 'run') {
      if (dist > bestRun.longestM) bestRun.longestM = dist
      if (speed > bestRun.bestSpeedKmh) bestRun.bestSpeedKmh = speed
      if (dist >= 1000 && dur > 0) {
        const p1k = paceSecKmFrom(dist, dur)
        if (!bestRun.best1kSec || p1k < bestRun.best1kSec) bestRun.best1kSec = p1k
      }
      if (dist >= 5000 && dur > 0) {
        const p5k = Math.round((dur / dist) * 5000)
        if (!bestRun.best5kSec || p5k < bestRun.best5kSec) bestRun.best5kSec = p5k
      }
      if (dist >= 10000 && dur > 0) {
        const p10k = Math.round((dur / dist) * 10000)
        if (!bestRun.best10kSec || p10k < bestRun.best10kSec) bestRun.best10kSec = p10k
      }
    } else if (s.sport === 'row' || s.sport === 'ski') {
      const target = s.sport === 'row' ? bestRow : bestSki
      if (dist > target.longestM) target.longestM = dist
      if (speed > target.bestSpeedKmh) target.bestSpeedKmh = speed
      if (dist >= 500 && dur > 0) {
        const p500 = paceSec500mFrom(dist, dur)
        if (!target.best500mSec || p500 < target.best500mSec) target.best500mSec = p500
      }
      if (dist >= 2000 && dur > 0) {
        const p2k = Math.round((dur / dist) * 2000)
        if (!target.best2000mSec || p2k < target.best2000mSec) target.best2000mSec = p2k
      }
    } else if (s.sport === 'airbike') {
      if (dist > bestAirbike.longestM) bestAirbike.longestM = dist
      if (speed > bestAirbike.bestSpeedKmh) bestAirbike.bestSpeedKmh = speed
      if (cal > bestAirbike.maxCalories) bestAirbike.maxCalories = cal
      if (watts > bestAirbike.maxWatts) bestAirbike.maxWatts = watts
    }
  }

  return { run: bestRun, row: bestRow, ski: bestSki, airbike: bestAirbike }
}
