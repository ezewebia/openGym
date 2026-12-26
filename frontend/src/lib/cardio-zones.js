// Heart rate zones (Z1-Z5) for cardio training: %FCmax or Karvonen (HRR) method.
// Pure helpers, no UI or store dependencies.

export const ZONE_DEFAULTS = [
  { z: 1, name: 'Recovery', minPct: 50, maxPct: 60, color: '#64d2ff' },
  { z: 2, name: 'Endurance', minPct: 60, maxPct: 70, color: '#30d158' },
  { z: 3, name: 'Tempo', minPct: 70, maxPct: 80, color: '#ffd60a' },
  { z: 4, name: 'Threshold', minPct: 80, maxPct: 90, color: '#ff9f0a' },
  { z: 5, name: 'VO2max', minPct: 90, maxPct: 100, color: '#ff453a' },
]

export const DEFAULT_FC_MAX = 190
export const DEFAULT_FC_REST = 60

/** Estimate FCmax from age (Tanaka formula: 208 - 0.7 * age). */
export function estimateFcMax(age) {
  const a = Number(age)
  if (!Number.isFinite(a) || a < 10 || a > 100) return DEFAULT_FC_MAX
  return Math.round(208 - 0.7 * a)
}

/** Normalize a cardio HR profile from S.cardioProfile. */
export function readHrProfile(raw) {
  const p = raw && typeof raw === 'object' ? raw : {}
  const fcMax = clampInt(p.fcMax, 110, 230, DEFAULT_FC_MAX)
  const fcRest = clampInt(p.fcRest, 30, fcMax - 20, DEFAULT_FC_REST)
  const method = p.method === 'karvonen' ? 'karvonen' : 'max'
  const custom = Array.isArray(p.zones) && p.zones.length === 5 ? p.zones : null
  const zones = ZONE_DEFAULTS.map((d, i) => {
    const c = custom?.[i]
    const minPct = clampInt(c?.minPct, 30, 99, d.minPct)
    const maxPct = clampInt(c?.maxPct, minPct + 1, 100, d.maxPct)
    return { ...d, minPct, maxPct }
  })
  return { fcMax, fcRest, method, zones }
}

function clampInt(v, min, max, fallback) {
  const n = Math.round(Number(v))
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, n))
}

/** Compute BPM bounds [minBpm, maxBpm] for each of the 5 zones. */
export function computeZones(rawProfile) {
  const p = readHrProfile(rawProfile)
  const reserve = Math.max(1, p.fcMax - p.fcRest)
  return p.zones.map(z => {
    const toBpm = pct => p.method === 'karvonen'
      ? Math.round(p.fcRest + (reserve * pct) / 100)
      : Math.round((p.fcMax * pct) / 100)
    return {
      ...z,
      minBpm: toBpm(z.minPct),
      maxBpm: z.z === 5 ? p.fcMax : toBpm(z.maxPct),
    }
  })
}

/** Return the zone object (1..5) for a given BPM, or null if below Z1 / invalid. */
export function zoneForBpm(bpm, rawProfile) {
  const b = Number(bpm)
  if (!Number.isFinite(b) || b < 25 || b > 250) return null
  const zones = computeZones(rawProfile)
  if (b < zones[0].minBpm) return null
  for (let i = zones.length - 1; i >= 0; i--) {
    if (b >= zones[i].minBpm) return zones[i]
  }
  return zones[0]
}

/** Compare current BPM against a target zone (1..5): 'below' | 'in' | 'above' | null. */
export function targetZoneStatus(bpm, targetZone, rawProfile) {
  const b = Number(bpm)
  const tz = Number(targetZone)
  if (!Number.isFinite(b) || b < 25 || !Number.isFinite(tz) || tz < 1 || tz > 5) return null
  const zones = computeZones(rawProfile)
  const zone = zones[tz - 1]
  if (!zone) return null
  if (b < zone.minBpm) return 'below'
  if (b > zone.maxBpm && tz < 5) return 'above'
  return 'in'
}

/**
 * Calculate time (in seconds) spent in each zone [z1, z2, z3, z4, z5] from timestamped
 * HR samples `[[tsMs, bpm], ...]` sorted or unsorted.
 */
export function zoneDistribution(samples, rawProfile) {
  const sec = [0, 0, 0, 0, 0]
  if (!Array.isArray(samples) || samples.length === 0) return sec
  const sorted = [...samples]
    .filter(s => Array.isArray(s) && Number.isFinite(s[0]) && Number.isFinite(s[1]))
    .sort((a, b) => a[0] - b[0])
  if (sorted.length === 0) return sec
  if (sorted.length === 1) {
    const z = zoneForBpm(sorted[0][1], rawProfile)
    if (z) sec[z.z - 1] += 1
    return sec
  }
  for (let i = 0; i < sorted.length; i++) {
    const [t, bpm] = sorted[i]
    const nextT = i < sorted.length - 1 ? sorted[i + 1][0] : t + 1000
    // Cap gap between samples at 15s so pauses/disconnects don't inflate zone time.
    const dt = Math.max(0, Math.min(15, (nextT - t) / 1000))
    const z = zoneForBpm(bpm, rawProfile)
    if (z) sec[z.z - 1] += dt
  }
  return sec.map(v => Math.round(v))
}
