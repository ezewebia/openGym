// Structured cardio workouts & interval blocks:
// - Sports: run, airbike, row, ski (plus ride, swim, walk, other)
// - Pace helpers: km/h <-> min/km <-> min/500m (for rower & SkiErg)
// - Block builder / flattener: warmup, work, rest, cooldown, repeat groups
// - Starter interval templates & session summarization

export const CARDIO_SPORTS = ['run', 'airbike', 'row', 'ski', 'ride', 'swim', 'walk', 'other']

export const CARDIO_SPORT_META = {
  run: { label: 'Running', icon: 'figureRun', paceUnit: 'min_km', defaultDistM: 5000 },
  airbike: { label: 'Airbike', icon: 'bike', paceUnit: 'kmh', defaultDistM: 4000 },
  row: { label: 'Rowing', icon: 'arm', paceUnit: 'min_500m', defaultDistM: 2000 },
  ski: { label: 'SkiErg', icon: 'snowflake', paceUnit: 'min_500m', defaultDistM: 2000 },
  ride: { label: 'Cycling', icon: 'bike', paceUnit: 'kmh', defaultDistM: 20000 },
  swim: { label: 'Swimming', icon: 'swim', paceUnit: 'min_500m', defaultDistM: 1000 },
  walk: { label: 'Walking', icon: 'person', paceUnit: 'min_km', defaultDistM: 3000 },
  other: { label: 'Cardio', icon: 'heart', paceUnit: 'min_km', defaultDistM: 2000 },
}

export const BLOCK_KINDS = ['warmup', 'work', 'rest', 'cooldown']

/** Format seconds as M:SS or H:MM:SS. */
export function fmtDuration(totalSec) {
  const s = Math.max(0, Math.round(Number(totalSec) || 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
  return `${m}:${String(sec).padStart(2, '0')}`
}

/** Speed in km/h from distance (metres) and duration (seconds). */
export function speedKmhFrom(distanceM, durationSec) {
  const m = Number(distanceM)
  const s = Number(durationSec)
  if (!Number.isFinite(m) || m <= 0 || !Number.isFinite(s) || s <= 0) return 0
  return Math.round(((m / 1000) / (s / 3600)) * 100) / 100
}

/** Pace in seconds per km from speed in km/h (0 if invalid). */
export function paceSecKmFromSpeed(kmh) {
  const v = Number(kmh)
  if (!Number.isFinite(v) || v <= 0) return 0
  return Math.round(3600 / v)
}

/** Pace in seconds per 500m (rower / SkiErg) from speed in km/h. */
export function paceSec500mFromSpeed(kmh) {
  const v = Number(kmh)
  if (!Number.isFinite(v) || v <= 0) return 0
  return Math.round(1800 / v)
}

/** Pace in seconds per km from distance (m) and duration (s). */
export function paceSecKmFrom(distanceM, durationSec) {
  const m = Number(distanceM)
  const s = Number(durationSec)
  if (!Number.isFinite(m) || m <= 0 || !Number.isFinite(s) || s <= 0) return 0
  return Math.round((s / m) * 1000)
}

/** Pace in seconds per 500m from distance (m) and duration (s). */
export function paceSec500mFrom(distanceM, durationSec) {
  const m = Number(distanceM)
  const s = Number(durationSec)
  if (!Number.isFinite(m) || m <= 0 || !Number.isFinite(s) || s <= 0) return 0
  return Math.round((s / m) * 500)
}

/** Format pace/speed according to sport's preferred unit ('min_km' | 'min_500m' | 'kmh'). */
export function fmtPaceForSport(kmh, sport = 'run') {
  const v = Number(kmh)
  if (!Number.isFinite(v) || v <= 0) return '–'
  const unit = CARDIO_SPORT_META[sport]?.paceUnit || 'min_km'
  if (unit === 'kmh') return `${v.toFixed(1)} km/h`
  if (unit === 'min_500m') return `${fmtDuration(paceSec500mFromSpeed(v))} /500m`
  return `${fmtDuration(paceSecKmFromSpeed(v))} /km`
}

/** Normalize a single leaf block. */
export function sanitizeLeafBlock(b) {
  if (!b || typeof b !== 'object') return null
  const kind = BLOCK_KINDS.includes(b.kind) ? b.kind : 'work'
  const durationSec = Math.max(0, Math.round(Number(b.durationSec) || 0))
  const distanceM = Math.max(0, Math.round(Number(b.distanceM) || 0))
  if (durationSec <= 0 && distanceM <= 0) return null
  const targetType = ['none', 'zone', 'pace', 'speed'].includes(b.targetType) ? b.targetType : 'none'
  const targetZone = targetType === 'zone' ? Math.max(1, Math.min(5, Math.round(Number(b.targetZone) || 2))) : undefined
  const targetPaceSec = targetType === 'pace' && Number(b.targetPaceSec) > 0 ? Math.round(Number(b.targetPaceSec)) : undefined
  const targetSpeedKmh = targetType === 'speed' && Number(b.targetSpeedKmh) > 0 ? Math.round(Number(b.targetSpeedKmh) * 10) / 10 : undefined
  const label = typeof b.label === 'string' && b.label.trim() ? b.label.trim().slice(0, 60) : undefined
  return {
    kind,
    ...(durationSec > 0 ? { durationSec } : {}),
    ...(distanceM > 0 ? { distanceM } : {}),
    targetType,
    ...(targetZone !== undefined ? { targetZone } : {}),
    ...(targetPaceSec !== undefined ? { targetPaceSec } : {}),
    ...(targetSpeedKmh !== undefined ? { targetSpeedKmh } : {}),
    ...(label ? { label } : {}),
  }
}

/**
 * Flatten structured blocks (including `{ kind: 'repeat', count, steps }`) into a linear
 * sequence of runnable steps for the live player.
 */
export function flattenBlocks(blocks) {
  const flat = []
  if (!Array.isArray(blocks)) return flat
  for (const b of blocks) {
    if (!b || typeof b !== 'object') continue
    if (b.kind === 'repeat' && Array.isArray(b.steps)) {
      const count = Math.max(1, Math.min(50, Math.round(Number(b.count) || 1)))
      const cleanSteps = b.steps.map(sanitizeLeafBlock).filter(Boolean)
      for (let r = 1; r <= count; r++) {
        for (const s of cleanSteps) {
          flat.push({
            ...s,
            stepIndex: flat.length,
            round: r,
            totalRounds: count,
          })
        }
      }
    } else {
      const leaf = sanitizeLeafBlock(b)
      if (leaf) {
        flat.push({
          ...leaf,
          stepIndex: flat.length,
          round: 1,
          totalRounds: 1,
        })
      }
    }
  }
  return flat
}

/** Total planned duration (seconds) and distance (metres) of a block list. */
export function plannedTotals(blocks) {
  const flat = flattenBlocks(blocks)
  let totalSec = 0
  let totalDistanceM = 0
  for (const s of flat) {
    totalSec += s.durationSec || 0
    totalDistanceM += s.distanceM || 0
  }
  return { steps: flat.length, totalSec, totalDistanceM }
}

/** Sanitize a cardio template/workout plan. */
export function sanitizeCardioPlan(plan) {
  if (!plan || typeof plan !== 'object') return null
  const id = typeof plan.id === 'string' && plan.id.trim() ? plan.id.trim() : `cp_${Date.now()}`
  const name = typeof plan.name === 'string' && plan.name.trim() ? plan.name.trim().slice(0, 80) : 'Cardio session'
  const sport = CARDIO_SPORTS.includes(plan.sport) ? plan.sport : 'run'
  const blocks = Array.isArray(plan.blocks) ? plan.blocks : []
  const note = typeof plan.note === 'string' && plan.note.trim() ? plan.note.trim().slice(0, 240) : undefined
  return {
    id,
    name,
    sport,
    blocks,
    ...(note ? { note } : {}),
    _ts: Number(plan._ts) || Date.now(),
  }
}

/** Built-in starter interval sessions tailored for Run, Airbike, Rowing, and SkiErg. */
export const STARTER_CARDIO_PLANS = [
  {
    id: 'starter_run_z2',
    name: 'Endurance Zone 2 (40 min)',
    sport: 'run',
    note: 'Conversational pace, keep HR in Zone 2.',
    blocks: [
      { kind: 'warmup', durationSec: 300, targetType: 'zone', targetZone: 1, label: 'Easy jog' },
      { kind: 'work', durationSec: 1800, targetType: 'zone', targetZone: 2, label: 'Steady Zone 2' },
      { kind: 'cooldown', durationSec: 300, targetType: 'zone', targetZone: 1, label: 'Walk / cool down' },
    ],
  },
  {
    id: 'starter_run_30_30',
    name: '30/30 Intervals (2x8)',
    sport: 'run',
    note: 'Classic VMA intervals: 30s hard, 30s easy, 2 blocks of 8.',
    blocks: [
      { kind: 'warmup', durationSec: 600, targetType: 'zone', targetZone: 2, label: 'Warm-up jog' },
      {
        kind: 'repeat',
        count: 8,
        steps: [
          { kind: 'work', durationSec: 30, targetType: 'zone', targetZone: 5, label: 'Fast' },
          { kind: 'rest', durationSec: 30, targetType: 'zone', targetZone: 2, label: 'Easy jog' },
        ],
      },
      { kind: 'rest', durationSec: 180, targetType: 'zone', targetZone: 1, label: 'Block recovery' },
      {
        kind: 'repeat',
        count: 8,
        steps: [
          { kind: 'work', durationSec: 30, targetType: 'zone', targetZone: 5, label: 'Fast' },
          { kind: 'rest', durationSec: 30, targetType: 'zone', targetZone: 2, label: 'Easy jog' },
        ],
      },
      { kind: 'cooldown', durationSec: 300, targetType: 'zone', targetZone: 1, label: 'Cool down' },
    ],
  },
  {
    id: 'starter_airbike_tabata',
    name: 'Airbike Tabata 20/10 (8x)',
    sport: 'airbike',
    note: 'All-out 20s sprints with 10s rest.',
    blocks: [
      { kind: 'warmup', durationSec: 300, targetType: 'zone', targetZone: 2, label: 'Easy spin' },
      {
        kind: 'repeat',
        count: 8,
        steps: [
          { kind: 'work', durationSec: 20, targetType: 'zone', targetZone: 5, label: 'Sprint' },
          { kind: 'rest', durationSec: 10, targetType: 'none', label: 'Rest' },
        ],
      },
      { kind: 'cooldown', durationSec: 300, targetType: 'zone', targetZone: 1, label: 'Easy spin' },
    ],
  },
  {
    id: 'starter_row_4x500',
    name: 'Rowing 4x500m',
    sport: 'row',
    note: '4 hard 500m pieces with 2 min rest.',
    blocks: [
      { kind: 'warmup', durationSec: 300, targetType: 'zone', targetZone: 2, label: 'Easy row' },
      {
        kind: 'repeat',
        count: 4,
        steps: [
          { kind: 'work', distanceM: 500, durationSec: 120, targetType: 'zone', targetZone: 4, label: '500m effort' },
          { kind: 'rest', durationSec: 120, targetType: 'zone', targetZone: 1, label: 'Paddle rest' },
        ],
      },
      { kind: 'cooldown', durationSec: 240, targetType: 'zone', targetZone: 1, label: 'Easy row' },
    ],
  },
  {
    id: 'starter_ski_emom',
    name: 'SkiErg 10x1 min / 1 min',
    sport: 'ski',
    note: '1 min strong pull, 1 min recovery.',
    blocks: [
      { kind: 'warmup', durationSec: 240, targetType: 'zone', targetZone: 2, label: 'Warm-up ski' },
      {
        kind: 'repeat',
        count: 10,
        steps: [
          { kind: 'work', durationSec: 60, targetType: 'zone', targetZone: 4, label: 'Threshold pull' },
          { kind: 'rest', durationSec: 60, targetType: 'zone', targetZone: 1, label: 'Easy recovery' },
        ],
      },
      { kind: 'cooldown', durationSec: 180, targetType: 'zone', targetZone: 1, label: 'Cool down' },
    ],
  },
]

/** Compute summary stats for a completed cardio session. */
export function summarizeCardioSession(session) {
  if (!session || typeof session !== 'object') {
    return { durationSec: 0, distanceM: 0, avgSpeedKmh: 0, avgPaceSecKm: 0, avgPaceSec500m: 0 }
  }
  const durationSec = Math.max(0, Math.round(Number(session.durationSec) || 0))
  const distanceM = Math.max(0, Math.round(Number(session.distanceM) || 0))
  const avgSpeedKmh = speedKmhFrom(distanceM, durationSec)
  const avgPaceSecKm = paceSecKmFrom(distanceM, durationSec)
  const avgPaceSec500m = paceSec500mFrom(distanceM, durationSec)
  return { durationSec, distanceM, avgSpeedKmh, avgPaceSecKm, avgPaceSec500m }
}

/** Suggested target speed (km/h) for each HR zone given a runner's VMA (km/h). */
export function vmaZoneTargets(vmaKmh) {
  const v = Number(vmaKmh)
  if (!Number.isFinite(v) || v <= 0) return []
  const pcts = [
    { z: 1, label: 'Recovery', pct: 0.60 },
    { z: 2, label: 'Endurance', pct: 0.70 },
    { z: 3, label: 'Tempo', pct: 0.80 },
    { z: 4, label: 'Threshold', pct: 0.88 },
    { z: 5, label: 'VMA', pct: 1.00 },
  ]
  return pcts.map(p => {
    const speedKmh = Math.round(v * p.pct * 10) / 10
    return {
      ...p,
      speedKmh,
      paceSecKm: paceSecKmFromSpeed(speedKmh),
    }
  })
}

/** Suggested /500m split targets (in seconds) given a 2000m time trial split in seconds. */
export function ergSplitTargets(split2kSec) {
  const s = Number(split2kSec)
  if (!Number.isFinite(s) || s <= 0) return []
  return [
    { label: 'Steady (Z2)', sec500m: Math.round(s + 14) },
    { label: 'Tempo (Z3)', sec500m: Math.round(s + 8) },
    { label: 'Threshold (Z4)', sec500m: Math.round(s + 3) },
    { label: '2k pace (Z5)', sec500m: Math.round(s) },
  ]
}

