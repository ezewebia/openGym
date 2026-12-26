// Cardio planning & multi-week cardio programmes (4-12 weeks).
// Pure helpers reading/writing S.cardioPlans, S.cardioWeek, S.cardioProgrammes, S.activeCardioProgramme.
import { STARTER_CARDIO_PLANS, sanitizeCardioPlan } from './cardio-intervals.js'
import { todayISO, weekKey, weekStartOf } from './format.ts'

export const STARTER_CARDIO_PROGRAMMES = [
  {
    id: 'cprog_z2_6w',
    name: 'Base Endurance Zone 2 (6 weeks)',
    sport: 'run',
    weeks: 6,
    note: '3 sessions/week building aerobic base (deload on week 4).',
    schedule: [
      { dayOffset: 1, planId: 'starter_run_z2', label: 'Easy Z2' },
      { dayOffset: 3, planId: 'starter_row_4x500', label: 'Rowing aerobic' },
      { dayOffset: 5, planId: 'starter_run_z2', label: 'Long Z2' },
    ],
    weekScale: [1.0, 1.1, 1.2, 0.8, 1.25, 1.35],
  },
  {
    id: 'cprog_hiit_6w',
    name: 'HIIT & Conditioning Mix (6 weeks)',
    sport: 'airbike',
    weeks: 6,
    note: 'Run 30/30, Airbike Tabata, Rowing & SkiErg intervals.',
    schedule: [
      { dayOffset: 1, planId: 'starter_run_30_30', label: '30/30 Run' },
      { dayOffset: 3, planId: 'starter_airbike_tabata', label: 'Airbike HIIT' },
      { dayOffset: 5, planId: 'starter_ski_emom', label: 'SkiErg 10x1m' },
    ],
    weekScale: [1.0, 1.0, 1.1, 0.8, 1.15, 1.2],
  },
  {
    id: 'cprog_10k_8w',
    name: '5K / 10K Progression (8 weeks)',
    sport: 'run',
    weeks: 8,
    note: 'Structured mix of Z2 endurance and intervals with taper.',
    schedule: [
      { dayOffset: 1, planId: 'starter_run_30_30', label: 'Intervals' },
      { dayOffset: 3, planId: 'starter_run_z2', label: 'Tempo / Z2' },
      { dayOffset: 6, planId: 'starter_run_z2', label: 'Long run' },
    ],
    weekScale: [1.0, 1.1, 1.2, 0.85, 1.25, 1.35, 1.15, 0.75],
  },
]

/** All available cardio plans: user's custom plans + built-in starter plans. */
export function allCardioPlans(S) {
  const custom = Array.isArray(S?.cardioPlans) ? S.cardioPlans.map(sanitizeCardioPlan).filter(Boolean) : []
  const seen = new Set(custom.map(p => p.id))
  const out = [...custom]
  for (const sp of STARTER_CARDIO_PLANS) {
    if (!seen.has(sp.id)) out.push(sp)
  }
  return out
}

export function cardioPlanById(S, id) {
  return allCardioPlans(S).find(p => p.id === id) || null
}

/** Save or update a custom cardio plan in S (mutates S). */
export function saveCardioPlan(S, plan) {
  const clean = sanitizeCardioPlan(plan)
  if (!clean) return null
  if (!Array.isArray(S.cardioPlans)) S.cardioPlans = []
  const idx = S.cardioPlans.findIndex(p => p && p.id === clean.id)
  if (idx >= 0) S.cardioPlans[idx] = clean
  else S.cardioPlans.unshift(clean)
  return clean
}

export function deleteCardioPlan(S, id) {
  if (!Array.isArray(S.cardioPlans)) return
  S.cardioPlans = S.cardioPlans.filter(p => p && p.id !== id)
}

/** Weekday cardio schedule: S.cardioWeek = { '0'..'6': string[] } */
export function cardioPlansOnWeekday(S, weekday) {
  const ids = S?.cardioWeek?.[String(weekday)]
  if (!Array.isArray(ids)) return []
  return ids.map(id => cardioPlanById(S, id)).filter(Boolean)
}

export function toggleCardioWeekday(S, weekday, planId) {
  if (!S.cardioWeek || typeof S.cardioWeek !== 'object') S.cardioWeek = {}
  const k = String(weekday)
  const cur = Array.isArray(S.cardioWeek[k]) ? [...S.cardioWeek[k]] : []
  const idx = cur.indexOf(planId)
  if (idx >= 0) cur.splice(idx, 1)
  else cur.push(planId)
  S.cardioWeek[k] = cur
}

export function allCardioProgrammes(S) {
  const custom = Array.isArray(S?.cardioProgrammes) ? S.cardioProgrammes : []
  const seen = new Set(custom.map(p => p.id))
  return [...custom, ...STARTER_CARDIO_PROGRAMMES.filter(p => !seen.has(p.id))]
}

export function startCardioProgramme(S, progId, today = todayISO()) {
  const prog = allCardioProgrammes(S).find(p => p.id === progId)
  if (!prog) return null
  S.activeCardioProgramme = {
    id: prog.id,
    startedOn: today,
    week: 1,
    _ts: Date.now(),
  }
  return S.activeCardioProgramme
}

export function stopCardioProgramme(S) {
  S.activeCardioProgramme = null
}

/** Current week (1..weeks) and scaled sessions for the active cardio programme. */
export function activeCardioProgrammeStatus(S, today = todayISO()) {
  const act = S?.activeCardioProgramme
  if (!act || !act.id) return null
  const prog = allCardioProgrammes(S).find(p => p.id === act.id)
  if (!prog) return null
  const ws = weekStartOf(S)
  const startWk = weekKey(act.startedOn || today, ws)
  const nowWk = weekKey(today, ws)
  const diffWeeks = Math.max(0, Math.round((new Date(nowWk + 'T12:00:00') - new Date(startWk + 'T12:00:00')) / (7 * 86400000)))
  const week = Math.min(prog.weeks, Math.max(1, diffWeeks + 1))
  const scale = prog.weekScale?.[week - 1] ?? 1
  const sessions = (prog.schedule || []).map(item => {
    const basePlan = cardioPlanById(S, item.planId)
    return {
      ...item,
      plan: basePlan,
      scale,
      isDeload: scale < 0.9,
    }
  }).filter(x => x.plan)
  return { programme: prog, week, totalWeeks: prog.weeks, scale, isDeload: scale < 0.9, sessions }
}
