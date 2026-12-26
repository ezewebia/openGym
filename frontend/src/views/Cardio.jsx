import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { useCardioSession } from '../store/useCardioSession.js'
import { t } from '../lib/i18n.js'
import { DAYS, weekOrder, weekStartOf, todayISO } from '../lib/format.ts'
import {
  CARDIO_SPORT_META,
  fmtDuration,
  fmtPaceForSport,
  plannedTotals,
  speedKmhFrom,
  vmaZoneTargets,
  ergSplitTargets,
} from '../lib/cardio-intervals.js'
import {
  computeZones,
  estimateFcMax,
  readHrProfile,
} from '../lib/cardio-zones.js'
import {
  polarizedDistribution,
  recentCardioLoad,
  cardioRecords,
} from '../lib/cardio-stats.js'
import {
  allCardioPlans,
  saveCardioPlan,
  deleteCardioPlan,
  cardioPlansOnWeekday,
  toggleCardioWeekday,
  allCardioProgrammes,
  startCardioProgramme,
  stopCardioProgramme,
  activeCardioProgrammeStatus,
} from '../lib/cardio-programmes.js'
import CardioBuilder from '../components/CardioBuilder.jsx'
import CardioHrChart from '../components/CardioHrChart.jsx'
import CardioRouteMap from '../components/CardioRouteMap.jsx'
import Icon from '../components/Icon.jsx'
import { Button } from '../components/ui.jsx'

const TABS = [
  { id: 'sessions', label: 'Sessions' },
  { id: 'stats', label: 'Stats' },
  { id: 'plan', label: 'Programmes' },
  { id: 'zones', label: 'HR Zones' },
]

function PaceChart({ sessions, sport }) {
  const pts = useMemo(() => {
    return [...sessions]
      .filter(s => s.durationSec > 0 && s.distanceM > 0)
      .slice(0, 14)
      .reverse()
      .map(s => ({
        d: s.d,
        speed: speedKmhFrom(s.distanceM, s.durationSec),
      }))
      .filter(p => p.speed > 0)
  }, [sessions])

  if (pts.length < 2) {
    return <div className="dim" style={{ fontSize: 13 }}>{t('Log at least 2 sessions with distance to see pace trends.')}</div>
  }

  const W = 320
  const H = 110
  const pad = 12
  const minV = Math.min(...pts.map(p => p.speed))
  const maxV = Math.max(...pts.map(p => p.speed))
  const span = Math.max(0.5, maxV - minV)

  const coords = pts.map((p, i) => {
    const x = pad + (i / (pts.length - 1)) * (W - pad * 2)
    const y = H - pad - ((p.speed - minV) / span) * (H - pad * 2)
    return `${x.toFixed(1)},${y.toFixed(1)}`
  }).join(' ')

  const latest = pts[pts.length - 1]
  const best = pts.reduce((a, b) => (b.speed > a.speed ? b : a), pts[0])

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 6 }}>
        <span className="dim">{t('Latest')}: <strong>{fmtPaceForSport(latest.speed, sport)}</strong></span>
        <span className="dim">{t('Best')}: <strong>{fmtPaceForSport(best.speed, sport)}</strong></span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 110, display: 'block' }}>
        <polyline
          fill="none"
          stroke="var(--accent, #30d158)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={coords}
        />
        {pts.map((p, i) => {
          const x = pad + (i / (pts.length - 1)) * (W - pad * 2)
          const y = H - pad - ((p.speed - minV) / span) * (H - pad * 2)
          return <circle key={p.d + i} cx={x} cy={y} r="3.2" fill="var(--accent, #30d158)" />
        })}
      </svg>
    </div>
  )
}

export default function Cardio() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const toast = useUI(s => s.toast)

  const liveSession = useCardioSession(s => s.session)
  const startLive = useCardioSession(s => s.start)
  const setLiveOpen = useCardioSession(s => s.setOpen)

  const [tab, setTab] = useState('sessions')
  const [sportFilter, setSportFilter] = useState('all')
  const [expandedId, setExpandedId] = useState(null)
  const [builderPlan, setBuilderPlan] = useState(null)
  const [ageInput, setAgeInput] = useState('')

  const rawProf = S.cardioProfile || {}
  const hrProf = readHrProfile(rawProf)
  const zones = computeZones(hrProf)

  const plans = allCardioPlans(S)
  const sessions = Array.isArray(S.cardioSessions) ? S.cardioSessions : []
  const filteredSessions = sportFilter === 'all' ? sessions : sessions.filter(s => s.sport === sportFilter)

  const totalZoneSec = useMemo(() => {
    const out = [0, 0, 0, 0, 0]
    for (const s of filteredSessions) {
      if (Array.isArray(s.zoneSeconds)) {
        for (let i = 0; i < 5; i++) out[i] += Number(s.zoneSeconds[i]) || 0
      }
    }
    return out
  }, [filteredSessions])

  const polarized = useMemo(() => polarizedDistribution(filteredSessions), [filteredSessions])
  const load7 = useMemo(() => recentCardioLoad(sessions, 7, todayISO()), [sessions])
  const prs = useMemo(() => cardioRecords(sessions), [sessions])

  const gymWorkouts7 = useMemo(() => {
    const end = new Date(todayISO() + 'T23:59:59').getTime()
    const start = end - 7 * 86400000
    return (Array.isArray(S.workouts) ? S.workouts : []).filter(w => {
      if (!w?.d) return false
      const tms = new Date(w.d + 'T12:00:00').getTime()
      return tms >= start && tms <= end
    }).length
  }, [S.workouts])

  const vmaTargets = useMemo(() => vmaZoneTargets(rawProf.vmaKmh), [rawProf.vmaKmh])
  const rowSplits = useMemo(() => ergSplitTargets(rawProf.row2kSplitSec), [rawProf.row2kSplitSec])

  const progStatus = activeCardioProgrammeStatus(S, todayISO())
  const programmes = allCardioProgrammes(S)
  const weekdays = weekOrder(weekStartOf(S))

  const duplicatePlan = p => {
    const copy = {
      ...JSON.parse(JSON.stringify(p)),
      id: `cp_${Date.now()}`,
      name: `${p.name} (${t('Copy')})`,
    }
    setBuilderPlan(copy)
  }

  return (
    <div className="page">
      <div className="page-head" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <button type="button" className="iconbtn" aria-label={t('Back')} onClick={() => nav(-1)}>
          <Icon name="chevronLeft" />
        </button>
        <h1 style={{ margin: 0, fontSize: 22 }}>{t('Cardio')}</h1>
      </div>

      {liveSession && (
        <div className="card" style={{ padding: 12, marginBottom: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderColor: 'var(--accent, #30d158)' }}>
          <div>
            <div style={{ fontWeight: 700 }}>{liveSession.name}</div>
            <div className="dim" style={{ fontSize: 12 }}>
              {liveSession.currentBpm ? `♥ ${liveSession.currentBpm} bpm · ` : ''}
              {t('Live session in progress')}
            </div>
          </div>
          <Button variant="primary" onClick={() => setLiveOpen(true)}>{t('Resume')}</Button>
        </div>
      )}

      <div className="chips" style={{ display: 'flex', gap: 6, marginBottom: 14, overflowX: 'auto' }}>
        {TABS.map(tb => (
          <button
            key={tb.id}
            type="button"
            className={'chip' + (tab === tb.id ? ' on' : '')}
            onClick={() => setTab(tb.id)}
          >
            {t(tb.label)}
          </button>
        ))}
      </div>

      {tab === 'sessions' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="dim" style={{ fontSize: 13 }}>{t('Interval & endurance sessions')}</span>
            <Button variant="primary" onClick={() => setBuilderPlan({ id: `cp_${Date.now()}`, name: '', sport: 'run', blocks: [] })}>+ {t('New session')}</Button>
          </div>

          {builderPlan && (
            <CardioBuilder
              initialPlan={builderPlan}
              onCancel={() => setBuilderPlan(null)}
              onSave={saved => {
                update(st => saveCardioPlan(st, saved))
                setBuilderPlan(null)
                toast(t('Cardio session saved'))
              }}
            />
          )}

          {plans.map(p => {
            const totals = plannedTotals(p.blocks)
            const meta = CARDIO_SPORT_META[p.sport] || CARDIO_SPORT_META.run
            const isCustom = !p.id.startsWith('starter_')
            return (
              <div className="card" key={p.id} style={{ padding: 14, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700 }}>{p.name}</div>
                  <div className="dim" style={{ fontSize: 12, marginTop: 2 }}>
                    {t(meta.label)} · {fmtDuration(totals.totalSec)} · {totals.steps} {t('blocks')}
                    {totals.totalDistanceM > 0 ? ` · ${totals.totalDistanceM} m` : ''}
                  </div>
                  {p.note && <div className="dim" style={{ fontSize: 12, marginTop: 3 }}>{p.note}</div>}
                </div>
                <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  <button
                    type="button"
                    className="iconbtn"
                    aria-label={t('Duplicate')}
                    title={t('Duplicate')}
                    onClick={() => duplicatePlan(p)}
                  >
                    <Icon name="copy" />
                  </button>
                  {isCustom && (
                    <>
                      <button
                        type="button"
                        className="iconbtn"
                        aria-label={t('Edit')}
                        title={t('Edit')}
                        onClick={() => setBuilderPlan(p)}
                      >
                        <Icon name="edit" />
                      </button>
                      <button
                        type="button"
                        className="iconbtn"
                        aria-label={t('Delete')}
                        onClick={() => update(st => deleteCardioPlan(st, p.id))}
                      >
                        <Icon name="trash" />
                      </button>
                    </>
                  )}
                  <Button variant="primary" onClick={() => startLive(p)}>{t('Start')}</Button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {tab === 'stats' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="card" style={{ padding: 14, display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, textAlign: 'center' }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 20 }}>{load7.load}</div>
              <div className="dim" style={{ fontSize: 11 }}>{t('7d cardio load')}</div>
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 20 }}>{load7.minutes} min</div>
              <div className="dim" style={{ fontSize: 11 }}>{load7.count} {t('sessions')}</div>
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 20 }}>{gymWorkouts7}</div>
              <div className="dim" style={{ fontSize: 11 }}>{t('7d strength')}</div>
            </div>
          </div>

          <div className="chips" style={{ display: 'flex', gap: 6, overflowX: 'auto' }}>
            {['all', 'run', 'airbike', 'row', 'ski'].map(sp => (
              <button
                key={sp}
                type="button"
                className={'chip' + (sportFilter === sp ? ' on' : '')}
                onClick={() => setSportFilter(sp)}
              >
                {sp === 'all' ? t('All') : t(CARDIO_SPORT_META[sp].label)}
              </button>
            ))}
          </div>

          <div className="card" style={{ padding: 14 }}>
            <div style={{ fontWeight: 700, marginBottom: 8 }}>{t('Pace & speed trend')}</div>
            <PaceChart sessions={filteredSessions} sport={sportFilter === 'all' ? 'run' : sportFilter} />
          </div>

          <div className="card" style={{ padding: 14 }}>
            <div style={{ fontWeight: 700, marginBottom: 8 }}>{t('Time in HR zones')}</div>
            {totalZoneSec.every(v => v === 0) ? (
              <div className="dim" style={{ fontSize: 13 }}>{t('Connect your Polar strap during sessions to track HR zones.')}</div>
            ) : (
              <>
                <div style={{ display: 'flex', height: 10, borderRadius: 999, overflow: 'hidden', marginBottom: 10 }}>
                  {polarized.lowPct > 0 && <div style={{ width: `${polarized.lowPct}%`, background: '#30d158' }} />}
                  {polarized.modPct > 0 && <div style={{ width: `${polarized.modPct}%`, background: '#ffd60a' }} />}
                  {polarized.highPct > 0 && <div style={{ width: `${polarized.highPct}%`, background: '#ff453a' }} />}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 10 }} className="dim">
                  <span>Z1–Z2: {polarized.lowPct}%</span>
                  <span>Z3: {polarized.modPct}%</span>
                  <span>Z4–Z5: {polarized.highPct}%</span>
                </div>
                <div className="cp-zone-bars">
                  {zones.map((z, idx) => {
                    const sum = totalZoneSec.reduce((a, b) => a + b, 0) || 1
                    return (
                      <div className="cp-zone-bar-row" key={z.z}>
                        <span style={{ fontWeight: 700, color: z.color }}>Z{z.z}</span>
                        <div className="cp-zone-track">
                          <div className="cp-zone-fill" style={{ width: `${Math.round((totalZoneSec[idx] / sum) * 100)}%`, background: z.color }} />
                        </div>
                        <span className="dim" style={{ textAlign: 'right' }}>{fmtDuration(totalZoneSec[idx])}</span>
                      </div>
                    )
                  })}
                </div>
              </>
            )}
          </div>

          <div className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
            <div style={{ fontWeight: 700, marginBottom: 2 }}>{t('Personal records')}</div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>{t('Running')}</span>
              <span className="dim">
                {prs.run.best1kSec ? `1k ${fmtDuration(prs.run.best1kSec)}` : '–'}
                {prs.run.best5kSec ? ` · 5k ${fmtDuration(prs.run.best5kSec)}` : ''}
                {prs.run.longestM ? ` · Max ${(prs.run.longestM / 1000).toFixed(1)} km` : ''}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>{t('Rowing')}</span>
              <span className="dim">
                {prs.row.best500mSec ? `500m ${fmtDuration(prs.row.best500mSec)}` : '–'}
                {prs.row.best2000mSec ? ` · 2k ${fmtDuration(prs.row.best2000mSec)}` : ''}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>{t('SkiErg')}</span>
              <span className="dim">
                {prs.ski.best500mSec ? `500m ${fmtDuration(prs.ski.best500mSec)}` : '–'}
                {prs.ski.best2000mSec ? ` · 2k ${fmtDuration(prs.ski.best2000mSec)}` : ''}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>{t('Airbike')}</span>
              <span className="dim">
                {prs.airbike.maxCalories ? `${prs.airbike.maxCalories} kcal` : '–'}
                {prs.airbike.maxWatts ? ` · ${prs.airbike.maxWatts} W` : ''}
              </span>
            </div>
          </div>

          <div style={{ fontWeight: 700, marginTop: 4 }}>{t('Past cardio sessions')} ({filteredSessions.length})</div>
          {filteredSessions.length === 0 ? (
            <div className="card dim" style={{ padding: 14, fontSize: 13 }}>{t('No cardio sessions logged yet.')}</div>
          ) : (
            filteredSessions.map(s => {
              const spd = speedKmhFrom(s.distanceM, s.durationSec)
              const open = expandedId === s.id
              return (
                <div className="card" key={s.id} style={{ padding: 14 }}>
                  <div
                    style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' }}
                    onClick={() => setExpandedId(open ? null : s.id)}
                  >
                    <div>
                      <div style={{ fontWeight: 700 }}>{s.name}</div>
                      <div className="dim" style={{ fontSize: 12 }}>
                        {s.d} · {t(CARDIO_SPORT_META[s.sport]?.label || 'Cardio')} · {fmtDuration(s.durationSec)}
                        {s.distanceM > 0 ? ` · ${(s.distanceM / 1000).toFixed(2)} km` : ''}
                        {spd > 0 ? ` · ${fmtPaceForSport(spd, s.sport)}` : ''}
                        {s.elevationGainM > 0 ? ` · +${Math.round(s.elevationGainM)} m` : ''}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', fontSize: 12 }}>
                      {s.avgHr ? <div>♥ {s.avgHr} / {s.maxHr || s.avgHr}</div> : null}
                      {s.calories ? <div className="dim">{s.calories} kcal</div> : null}
                      <span className="dim">{open ? '▲' : '▼'}</span>
                    </div>
                  </div>
                  {open && (
                    <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--line, rgba(255,255,255,0.1))', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12 }}>
                      {s.note && <div>{s.note}</div>}
                      {s.avgWatts ? <div className="dim">{t('Avg Watts')}: <strong>{s.avgWatts} W</strong></div> : null}
                      {Array.isArray(s.hrTrace) && s.hrTrace.length >= 2 && (
                        <CardioHrChart samples={s.hrTrace} profile={S.cardioProfile} height={90} />
                      )}
                      {Array.isArray(s.route) && s.route.length >= 2 && (
                        <CardioRouteMap route={s.route} height={170} />
                      )}
                      {Array.isArray(s.laps) && s.laps.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {s.laps.map((l, i) => (
                            <div key={i} style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <span>#{i + 1} {l.label || l.kind}</span>
                              <span className="dim">
                                {fmtDuration(l.actualSec)}
                                {l.avgHr ? ` · ♥ ${l.avgHr}` : ''}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      )}

      {tab === 'plan' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="card" style={{ padding: 14 }}>
            <div style={{ fontWeight: 700, marginBottom: 8 }}>{t('Long-term cardio programmes')}</div>
            {progStatus ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontWeight: 700 }}>{progStatus.programme.name}</div>
                    <div className="dim" style={{ fontSize: 12 }}>
                      {t('Week {0} of {1}', progStatus.week, progStatus.totalWeeks)}
                      {progStatus.isDeload ? ` · ${t('Deload week')}` : ''}
                    </div>
                  </div>
                  <Button variant="ghost" onClick={() => update(st => stopCardioProgramme(st))}>{t('End')}</Button>
                </div>
                {progStatus.sessions.map((item, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderTop: '1px solid var(--line, rgba(255,255,255,0.08))' }}>
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 600 }}>{item.label || item.plan.name}</div>
                      <div className="dim" style={{ fontSize: 12 }}>{item.plan.name}</div>
                    </div>
                    <Button variant="primary" onClick={() => startLive(item.plan)}>{t('Start')}</Button>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {programmes.map(p => (
                  <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderTop: '1px solid var(--line, rgba(255,255,255,0.08))' }}>
                    <div style={{ flex: 1, paddingRight: 8 }}>
                      <div style={{ fontWeight: 600 }}>{p.name}</div>
                      <div className="dim" style={{ fontSize: 12 }}>{p.note}</div>
                    </div>
                    <Button variant="secondary" onClick={() => {
                      update(st => startCardioProgramme(st, p.id))
                      toast(t('Cardio programme started'))
                    }}>{t('Start')}</Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card" style={{ padding: 14 }}>
            <div style={{ fontWeight: 700, marginBottom: 8 }}>{t('Weekly cardio schedule')}</div>
            {weekdays.map(d => {
              const assigned = cardioPlansOnWeekday(S, d)
              return (
                <div key={d} style={{ padding: '8px 0', borderTop: '1px solid var(--line, rgba(255,255,255,0.08))' }}>
                  <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 6 }}>{t(DAYS[d])}</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {plans.map(p => {
                      const on = assigned.some(a => a.id === p.id)
                      return (
                        <button
                          key={p.id}
                          type="button"
                          className={'chip' + (on ? ' on' : '')}
                          onClick={() => update(st => toggleCardioWeekday(st, d, p.id))}
                        >
                          {p.name}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {tab === 'zones' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontWeight: 700 }}>{t('Heart rate profile')}</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label className="dim" style={{ fontSize: 12 }}>{t('Max HR (bpm)')}</label>
                <input
                  type="number"
                  className="inp"
                  value={hrProf.fcMax}
                  onChange={e => update(st => {
                    st.cardioProfile = { ...readHrProfile(st.cardioProfile), lastSensor: st.cardioProfile?.lastSensor, zoneAlerts: st.cardioProfile?.zoneAlerts, vmaKmh: st.cardioProfile?.vmaKmh, row2kSplitSec: st.cardioProfile?.row2kSplitSec, fcMax: Number(e.target.value) || 190 }
                  })}
                />
              </div>
              <div>
                <label className="dim" style={{ fontSize: 12 }}>{t('Resting HR (bpm)')}</label>
                <input
                  type="number"
                  className="inp"
                  value={hrProf.fcRest}
                  onChange={e => update(st => {
                    st.cardioProfile = { ...readHrProfile(st.cardioProfile), lastSensor: st.cardioProfile?.lastSensor, zoneAlerts: st.cardioProfile?.zoneAlerts, vmaKmh: st.cardioProfile?.vmaKmh, row2kSplitSec: st.cardioProfile?.row2kSplitSec, fcRest: Number(e.target.value) || 60 }
                  })}
                />
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                type="number"
                className="inp"
                style={{ width: 90 }}
                placeholder={t('Age')}
                value={ageInput}
                onChange={e => setAgeInput(e.target.value)}
              />
              <Button variant="secondary" onClick={() => {
                const est = estimateFcMax(ageInput)
                update(st => { st.cardioProfile = { ...(st.cardioProfile || {}), fcMax: est } })
                toast(t('Estimated Max HR: {0} bpm', est))
              }}>{t('Estimate from age')}</Button>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={'chip' + (hrProf.method === 'max' ? ' on' : '')}
                onClick={() => update(st => { st.cardioProfile = { ...(st.cardioProfile || {}), method: 'max' } })}
              >% FCmax</button>
              <button
                type="button"
                className={'chip' + (hrProf.method === 'karvonen' ? ' on' : '')}
                onClick={() => update(st => { st.cardioProfile = { ...(st.cardioProfile || {}), method: 'karvonen' } })}
              >Karvonen (HRR)</button>
              <button
                type="button"
                className={'chip' + (rawProf.zoneAlerts !== false ? ' on' : '')}
                onClick={() => update(st => { st.cardioProfile = { ...(st.cardioProfile || {}), zoneAlerts: rawProf.zoneAlerts === false } })}
              >{t('Zone alerts')}</button>
            </div>

            {rawProf.lastSensor?.address && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 6, borderTop: '1px solid var(--line, rgba(255,255,255,0.08))', fontSize: 13 }}>
                <span>Polar: <strong>{rawProf.lastSensor.name || rawProf.lastSensor.address}</strong></span>
                <Button variant="ghost" onClick={() => update(st => {
                  const cp = { ...(st.cardioProfile || {}) }
                  delete cp.lastSensor
                  st.cardioProfile = cp
                })}>{t('Forget')}</Button>
              </div>
            )}
          </div>

          <div className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontWeight: 700 }}>{t('Target zones (Z1–Z5)')}</div>
            {zones.map(z => (
              <div key={z.z} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 0', borderTop: '1px solid var(--line, rgba(255,255,255,0.08))' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ width: 12, height: 12, borderRadius: 99, background: z.color, display: 'inline-block' }} />
                  <strong>Z{z.z}</strong>
                  <span>{t(z.name)}</span>
                </div>
                <span className="dim">{z.minBpm} – {z.maxBpm} bpm ({z.minPct}–{z.maxPct}%)</span>
              </div>
            ))}
          </div>

          <div className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontWeight: 700 }}>{t('VMA & erg splits')}</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label className="dim" style={{ fontSize: 12 }}>VMA (km/h)</label>
                <input
                  type="number"
                  step="0.5"
                  className="inp"
                  placeholder="15.0"
                  value={rawProf.vmaKmh || ''}
                  onChange={e => update(st => { st.cardioProfile = { ...(st.cardioProfile || {}), vmaKmh: Number(e.target.value) || 0 } })}
                />
              </div>
              <div>
                <label className="dim" style={{ fontSize: 12 }}>{t('2k split (sec/500m)')}</label>
                <input
                  type="number"
                  className="inp"
                  placeholder="115"
                  value={rawProf.row2kSplitSec || ''}
                  onChange={e => update(st => { st.cardioProfile = { ...(st.cardioProfile || {}), row2kSplitSec: Number(e.target.value) || 0 } })}
                />
              </div>
            </div>
            {vmaTargets.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 12 }}>
                {vmaTargets.map(vt => (
                  <span key={vt.z} className="chip">Z{vt.z}: {fmtDuration(vt.paceSecKm)}/km ({vt.speedKmh})</span>
                ))}
              </div>
            )}
            {rowSplits.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 12 }}>
                {rowSplits.map(rs => (
                  <span key={rs.label} className="chip">{rs.label}: {fmtDuration(rs.sec500m)}/500m</span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
