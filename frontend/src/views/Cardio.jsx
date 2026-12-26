import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { useCardioSession } from '../store/useCardioSession.js'
import { t } from '../lib/i18n.js'
import { DAYS, weekOrder, weekStartOf, todayISO } from '../lib/format.ts'
import {
  CARDIO_SPORTS,
  CARDIO_SPORT_META,
  fmtDuration,
  fmtPaceForSport,
  plannedTotals,
  speedKmhFrom,
} from '../lib/cardio-intervals.js'
import {
  computeZones,
  estimateFcMax,
  readHrProfile,
} from '../lib/cardio-zones.js'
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

  // Interval builder state
  const [editing, setEditing] = useState(null)

  // HR zones state
  const hrProf = readHrProfile(S.cardioProfile)
  const zones = computeZones(hrProf)
  const [ageInput, setAgeInput] = useState('')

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

  const progStatus = activeCardioProgrammeStatus(S, todayISO())
  const programmes = allCardioProgrammes(S)
  const weekdays = weekOrder(weekStartOf(S))

  const openNewBuilder = () => {
    setEditing({
      id: `cp_${Date.now()}`,
      name: '',
      sport: 'run',
      warmupMin: 5,
      rounds: 6,
      workSec: 30,
      restSec: 30,
      workZone: 4,
      restZone: 2,
      cooldownMin: 5,
      note: '',
    })
  }

  const saveBuilder = () => {
    if (!editing) return
    const blocks = []
    if (Number(editing.warmupMin) > 0) {
      blocks.push({ kind: 'warmup', durationSec: Math.round(Number(editing.warmupMin) * 60), targetType: 'zone', targetZone: 1, label: 'Warm-up' })
    }
    const rounds = Math.max(1, Math.round(Number(editing.rounds) || 1))
    const workSec = Math.max(5, Math.round(Number(editing.workSec) || 30))
    const restSec = Math.max(0, Math.round(Number(editing.restSec) || 0))
    if (rounds === 1 && restSec === 0) {
      blocks.push({ kind: 'work', durationSec: workSec, targetType: 'zone', targetZone: Number(editing.workZone) || 3, label: 'Effort' })
    } else {
      const steps = [{ kind: 'work', durationSec: workSec, targetType: 'zone', targetZone: Number(editing.workZone) || 4, label: 'Effort' }]
      if (restSec > 0) steps.push({ kind: 'rest', durationSec: restSec, targetType: 'zone', targetZone: Number(editing.restZone) || 2, label: 'Recovery' })
      blocks.push({ kind: 'repeat', count: rounds, steps })
    }
    if (Number(editing.cooldownMin) > 0) {
      blocks.push({ kind: 'cooldown', durationSec: Math.round(Number(editing.cooldownMin) * 60), targetType: 'zone', targetZone: 1, label: 'Cool-down' })
    }
    update(st => {
      saveCardioPlan(st, {
        id: editing.id,
        name: editing.name.trim() || `${t(CARDIO_SPORT_META[editing.sport]?.label || 'Cardio')} ${rounds}×`,
        sport: editing.sport,
        blocks,
        note: editing.note,
      })
    })
    setEditing(null)
    toast(t('Cardio session saved'))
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
            <Button variant="primary" onClick={openNewBuilder}>+ {t('New session')}</Button>
          </div>

          {editing && (
            <div className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontWeight: 700 }}>{t('Build interval session')}</div>
              <input
                className="inp"
                placeholder={t('Session name (e.g. 30/30 VMA)')}
                value={editing.name}
                onChange={e => setEditing({ ...editing, name: e.target.value })}
              />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label className="dim" style={{ fontSize: 12 }}>{t('Sport')}</label>
                  <select className="inp" value={editing.sport} onChange={e => setEditing({ ...editing, sport: e.target.value })}>
                    {CARDIO_SPORTS.map(sp => (
                      <option key={sp} value={sp}>{t(CARDIO_SPORT_META[sp].label)}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="dim" style={{ fontSize: 12 }}>{t('Repeats')}</label>
                  <input type="number" className="inp" min="1" max="50" value={editing.rounds} onChange={e => setEditing({ ...editing, rounds: e.target.value })} />
                </div>
                <div>
                  <label className="dim" style={{ fontSize: 12 }}>{t('Effort (sec)')}</label>
                  <input type="number" className="inp" min="5" value={editing.workSec} onChange={e => setEditing({ ...editing, workSec: e.target.value })} />
                </div>
                <div>
                  <label className="dim" style={{ fontSize: 12 }}>{t('Recovery (sec)')}</label>
                  <input type="number" className="inp" min="0" value={editing.restSec} onChange={e => setEditing({ ...editing, restSec: e.target.value })} />
                </div>
                <div>
                  <label className="dim" style={{ fontSize: 12 }}>{t('Effort target zone')}</label>
                  <select className="inp" value={editing.workZone} onChange={e => setEditing({ ...editing, workZone: e.target.value })}>
                    {[1, 2, 3, 4, 5].map(z => <option key={z} value={z}>Z{z}</option>)}
                  </select>
                </div>
                <div>
                  <label className="dim" style={{ fontSize: 12 }}>{t('Recovery zone')}</label>
                  <select className="inp" value={editing.restZone} onChange={e => setEditing({ ...editing, restZone: e.target.value })}>
                    {[1, 2, 3, 4, 5].map(z => <option key={z} value={z}>Z{z}</option>)}
                  </select>
                </div>
                <div>
                  <label className="dim" style={{ fontSize: 12 }}>{t('Warm-up (min)')}</label>
                  <input type="number" className="inp" min="0" value={editing.warmupMin} onChange={e => setEditing({ ...editing, warmupMin: e.target.value })} />
                </div>
                <div>
                  <label className="dim" style={{ fontSize: 12 }}>{t('Cool-down (min)')}</label>
                  <input type="number" className="inp" min="0" value={editing.cooldownMin} onChange={e => setEditing({ ...editing, cooldownMin: e.target.value })} />
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button variant="ghost" style={{ flex: 1 }} onClick={() => setEditing(null)}>{t('Cancel')}</Button>
                <Button variant="primary" style={{ flex: 1 }} onClick={saveBuilder}>{t('Save')}</Button>
              </div>
            </div>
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
                <div style={{ display: 'flex', gap: 6 }}>
                  {isCustom && (
                    <button
                      type="button"
                      className="iconbtn"
                      aria-label={t('Delete')}
                      onClick={() => update(st => deleteCardioPlan(st, p.id))}
                    >
                      <Icon name="trash" />
                    </button>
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
            )}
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
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', fontSize: 12 }}>
                      {s.avgHr ? <div>♥ {s.avgHr} / {s.maxHr || s.avgHr}</div> : null}
                      <span className="dim">{open ? '▲' : '▼'}</span>
                    </div>
                  </div>
                  {open && (
                    <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--line, rgba(255,255,255,0.1))', fontSize: 12 }}>
                      {s.note && <div style={{ marginBottom: 6 }}>{s.note}</div>}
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
                    st.cardioProfile = { ...readHrProfile(st.cardioProfile), fcMax: Number(e.target.value) || 190 }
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
                    st.cardioProfile = { ...readHrProfile(st.cardioProfile), fcRest: Number(e.target.value) || 60 }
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
                update(st => { st.cardioProfile = { ...readHrProfile(st.cardioProfile), fcMax: est } })
                toast(t('Estimated Max HR: {0} bpm', est))
              }}>{t('Estimate from age')}</Button>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className={'chip' + (hrProf.method === 'max' ? ' on' : '')}
                onClick={() => update(st => { st.cardioProfile = { ...readHrProfile(st.cardioProfile), method: 'max' } })}
              >% FCmax</button>
              <button
                type="button"
                className={'chip' + (hrProf.method === 'karvonen' ? ' on' : '')}
                onClick={() => update(st => { st.cardioProfile = { ...readHrProfile(st.cardioProfile), method: 'karvonen' } })}
              >Karvonen (HRR)</button>
            </div>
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
        </div>
      )}
    </div>
  )
}
