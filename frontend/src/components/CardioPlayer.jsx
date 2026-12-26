import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { useCardioSession } from '../store/useCardioSession.js'
import { t } from '../lib/i18n.js'
import { beep, vibrate } from '../lib/sound.js'
import { useWakeLock } from '../lib/wakelock.js'
import { setOverlayBack } from '../lib/back.js'
import {
  bleSupported,
  scanHrSensors,
  connectHrSensor,
  canAutoReconnect,
  startCardioNotification,
  updateCardioNotification,
  stopCardioNotification,
} from '../lib/ble-hr.js'
import { computeZones, zoneForBpm, targetZoneStatus, zoneDistribution } from '../lib/cardio-zones.js'
import { createZoneAlertState, evaluateZoneAlert } from '../lib/cardio-alerts.js'
import { CARDIO_SPORT_META, fmtDuration, fmtPaceForSport, speedKmhFrom } from '../lib/cardio-intervals.js'
import { withActivity } from '../lib/activities.js'
import CardioHrChart from './CardioHrChart.jsx'
import Icon from './Icon.jsx'
import { Button } from './ui.jsx'
import './CardioPlayer.css'

const KIND_LABELS = {
  warmup: 'Warm-up',
  work: 'Work',
  rest: 'Recovery',
  cooldown: 'Cool-down',
}

function speakLine(text, enabled) {
  if (!enabled || typeof window === 'undefined' || !window.speechSynthesis) return
  try {
    window.speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(text)
    window.speechSynthesis.speak(u)
  } catch { /* ignore TTS errors */ }
}

export default function CardioPlayer() {
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const toast = useUI(s => s.toast)

  const session = useCardioSession(s => s.session)
  const setOpen = useCardioSession(s => s.setOpen)
  const pause = useCardioSession(s => s.pause)
  const resume = useCardioSession(s => s.resume)
  const nextStep = useCardioSession(s => s.nextStep)
  const pushHrSample = useCardioSession(s => s.pushHrSample)
  const setBleState = useCardioSession(s => s.setBleState)
  const setBleDisconnect = useCardioSession(s => s.setBleDisconnect)
  const setGpsEnabled = useCardioSession(s => s.setGpsEnabled)
  const pushGpsFix = useCardioSession(s => s.pushGpsFix)
  const buildCompletedRecord = useCardioSession(s => s.buildCompletedRecord)
  const discard = useCardioSession(s => s.discard)

  const [now, setNow] = useState(() => Date.now())
  const [scanning, setScanning] = useState(false)
  const [bleDevices, setBleDevices] = useState(null)
  const [finishing, setFinishing] = useState(false)
  const [distInput, setDistInput] = useState('')
  const [calInput, setCalInput] = useState('')
  const [wattsInput, setWattsInput] = useState('')
  const [manualAvgHr, setManualAvgHr] = useState('')
  const [manualMaxHr, setManualMaxHr] = useState('')
  const [noteInput, setNoteInput] = useState('')

  const lastStepIdxRef = useRef(-1)
  const alertStateRef = useRef(createZoneAlertState())
  const autoTriedRef = useRef(null)
  const gpsWatchRef = useRef(null)
  const lastNotifRef = useRef(0)

  useWakeLock(!!session && session.open && !session.pausedAt)

  useEffect(() => {
    if (!session?.open) return
    return setOverlayBack(() => setOpen(false))
  }, [session?.open, setOpen])

  // Clock tick every 250ms while running
  useEffect(() => {
    if (!session || session.pausedAt) return
    const id = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(id)
  }, [session?.id, session?.pausedAt])

  // Android foreground notification lifecycle
  useEffect(() => {
    if (!session?.id) return
    startCardioNotification(session.name, t('Live session in progress'))
    return () => { stopCardioNotification() }
  }, [session?.id])

  // Update persistent notification ~once per second
  useEffect(() => {
    if (!session || session.pausedAt || finishing) return
    if (now - lastNotifRef.current < 1000) return
    lastNotifRef.current = now
    const step = session.steps[session.stepIdx]
    const elapsed = Math.max(0, (now - session.stepStartedAt) / 1000)
    const clock = step?.durationSec > 0 ? fmtDuration(Math.max(0, Math.ceil(step.durationSec - elapsed))) : fmtDuration(Math.floor(elapsed))
    const label = step?.label || t(KIND_LABELS[step?.kind] || 'Work')
    const hrTxt = session.currentBpm ? ` · ♥ ${session.currentBpm} bpm` : ''
    updateCardioNotification(session.name, `${label} ${clock}${hrTxt}`)
  }, [now, session, finishing])

  // Auto-reconnect saved Polar strap once per session on Android native
  useEffect(() => {
    if (!session || !canAutoReconnect()) return
    const saved = S.cardioProfile?.lastSensor
    if (!saved?.address || session.bleState !== 'disconnected' || autoTriedRef.current === session.id) return
    autoTriedRef.current = session.id
    setBleState('connecting', saved.name || 'Polar')
    connectHrSensor(saved, {
      onSample: ({ bpm, ts }) => pushHrSample(bpm, ts),
      onState: st => setBleState(st, saved.name || 'Polar'),
    })
      .then(disconnect => setBleDisconnect(disconnect))
      .catch(() => setBleState('disconnected', null))
  }, [session?.id, S.cardioProfile?.lastSensor])

  // Optional GPS watch for outdoor Run / Walk
  useEffect(() => {
    if (!session?.gpsEnabled || typeof navigator === 'undefined' || !navigator.geolocation) {
      if (gpsWatchRef.current != null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(gpsWatchRef.current)
        gpsWatchRef.current = null
      }
      return
    }
    gpsWatchRef.current = navigator.geolocation.watchPosition(
      pos => {
        pushGpsFix({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          ele: pos.coords.altitude,
          ts: pos.timestamp || Date.now(),
        })
      },
      () => { /* silently ignore transient GPS errors */ },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 10000 }
    )
    return () => {
      if (gpsWatchRef.current != null) {
        navigator.geolocation.clearWatch(gpsWatchRef.current)
        gpsWatchRef.current = null
      }
    }
  }, [session?.gpsEnabled, session?.id, pushGpsFix])

  // Auto-advance timed steps and play audio/haptic cues
  useEffect(() => {
    if (!session || session.pausedAt || session.completedSteps || finishing) return
    const step = session.steps[session.stepIdx]
    if (!step) return

    if (lastStepIdxRef.current !== session.stepIdx) {
      lastStepIdxRef.current = session.stepIdx
      alertStateRef.current = createZoneAlertState()
      beep(S.sound !== false, step.kind === 'work' ? 880 : 660, 0.14)
      vibrate([80, 40, 80])
      const label = step.label || t(KIND_LABELS[step.kind] || 'Work')
      const zTxt = step.targetType === 'zone' && step.targetZone ? `, Zone ${step.targetZone}` : ''
      speakLine(`${label}${zTxt}`, S.spokenCues === true)
    }

    if (step.durationSec > 0) {
      const elapsedSec = (now - session.stepStartedAt) / 1000
      if (elapsedSec >= step.durationSec) {
        nextStep(now)
      }
    }
  }, [now, session, finishing, nextStep, S.sound, S.spokenCues])

  // Zone-exit alerts with hysteresis
  useEffect(() => {
    if (!session || session.pausedAt || finishing || !session.currentBpm) return
    const step = session.steps[session.stepIdx]
    if (!step || step.targetType !== 'zone' || !step.targetZone) return
    const alertsEnabled = S.cardioProfile?.zoneAlerts !== false
    const res = evaluateZoneAlert(alertStateRef.current, {
      bpm: session.currentBpm,
      targetZone: step.targetZone,
      profile: S.cardioProfile,
      now,
      enabled: alertsEnabled,
    })
    alertStateRef.current = res.state
    if (res.alert === 'above') {
      beep(S.sound !== false, 520, 0.18)
      vibrate([120, 60, 120])
      speakLine(t('Ease off'), S.spokenCues === true)
    } else if (res.alert === 'below') {
      beep(S.sound !== false, 980, 0.15)
      vibrate([60, 40, 60])
      speakLine(t('Push harder'), S.spokenCues === true)
    }
  }, [now, session?.currentBpm, session?.stepIdx, session?.pausedAt, finishing, S.cardioProfile, S.sound, S.spokenCues])

  // Open finish screen automatically once all planned steps complete
  useEffect(() => {
    if (session?.completedSteps && !finishing) {
      setFinishing(true)
      const plannedDist = session.laps.reduce((a, l) => a + (l.distanceM || 0), 0)
      const autoDist = session.gpsDistanceM > 0 ? session.gpsDistanceM : plannedDist
      if (autoDist > 0) {
        const useMetres = session.sport === 'row' || session.sport === 'ski' || session.sport === 'swim'
        setDistInput(useMetres ? String(Math.round(autoDist)) : String(Math.round((autoDist / 1000) * 100) / 100))
      }
    }
  }, [session?.completedSteps, finishing])

  if (!session || !session.open) return null

  const sportMeta = CARDIO_SPORT_META[session.sport] || CARDIO_SPORT_META.run
  const useMetres = session.sport === 'row' || session.sport === 'ski' || session.sport === 'swim'
  const canGps = session.sport === 'run' || session.sport === 'walk'
  const effectiveNow = session.pausedAt || now
  const totalElapsedSec = Math.max(0, Math.round((effectiveNow - session.startedAt - session.pausedTotalMs) / 1000))
  const step = session.steps[session.stepIdx] || session.steps[session.steps.length - 1]
  const stepElapsedSec = Math.max(0, (effectiveNow - session.stepStartedAt) / 1000)
  const isTimed = step?.durationSec > 0
  const remainingSec = isTimed ? Math.max(0, Math.ceil(step.durationSec - stepElapsedSec)) : Math.floor(stepElapsedSec)
  const frac = isTimed ? Math.max(0, Math.min(1, 1 - stepElapsedSec / step.durationSec)) : null

  const next = session.steps[session.stepIdx + 1] || null
  const zones = computeZones(S.cardioProfile)
  const curZone = session.currentBpm ? zoneForBpm(session.currentBpm, S.cardioProfile) : null
  const zStatus = session.currentBpm && step?.targetType === 'zone' && step?.targetZone
    ? targetZoneStatus(session.currentBpm, step.targetZone, S.cardioProfile)
    : null

  const recentHrSamples = session.hrSamples.slice(-120)

  const handleScanBle = async () => {
    if (!bleSupported()) {
      toast(t('Bluetooth is not available on this device'))
      return
    }
    setScanning(true)
    try {
      const list = await scanHrSensors(5000)
      setBleDevices(list)
      if (!list.length) toast(t('No heart rate strap found'))
    } catch (e) {
      toast(e?.message || t('Bluetooth scan failed'))
    } finally {
      setScanning(false)
    }
  }

  const handleConnectDevice = async dev => {
    try {
      setBleDevices(null)
      setBleState('connecting', dev.name)
      const disconnect = await connectHrSensor(dev, {
        onSample: ({ bpm, ts }) => pushHrSample(bpm, ts),
        onState: st => setBleState(st, dev.name),
      })
      setBleDisconnect(disconnect)
      if (dev.address && canAutoReconnect()) {
        update(st => {
          st.cardioProfile = {
            ...(st.cardioProfile || {}),
            lastSensor: { address: dev.address, name: dev.name || 'Polar' },
          }
        })
      }
      toast(t('Connected to {0}', dev.name || 'Polar'))
    } catch (e) {
      setBleState('disconnected', null)
      toast(e?.message || t('Could not connect sensor'))
    }
  }

  const handleSaveFinish = async () => {
    const rawDist = parseFloat(String(distInput).replace(',', '.')) || 0
    const distanceM = rawDist > 0 ? (useMetres ? Math.round(rawDist) : Math.round(rawDist * 1000)) : Math.round(session.gpsDistanceM || 0)
    const record = buildCompletedRecord(S, {
      distanceM,
      calories: calInput || null,
      avgWatts: wattsInput || null,
      manualAvgHr: manualAvgHr || null,
      manualMaxHr: manualMaxHr || null,
      note: noteInput,
    })
    if (record) {
      update(st => {
        if (!Array.isArray(st.cardioSessions)) st.cardioSessions = []
        st.cardioSessions = [record, ...st.cardioSessions]
        const actSport = record.sport === 'airbike' ? 'ride' : record.sport
        st.activities = withActivity(st.activities, record.id, {
          d: record.d,
          sport: actSport,
          min: Math.max(1, Math.round(record.durationSec / 60)),
          ...(record.distanceM > 0 ? { km: Math.round((record.distanceM / 1000) * 100) / 100 } : {}),
          at: record.at,
          title: record.name,
          src: 'manual',
        })
      })
      toast(t('Cardio session saved'))
    }
    setFinishing(false)
    await stopCardioNotification()
    await discard()
  }

  const R = 46
  const C = 2 * Math.PI * R

  if (finishing) {
    const rawDist = parseFloat(String(distInput).replace(',', '.')) || 0
    const distM = rawDist > 0 ? (useMetres ? Math.round(rawDist) : Math.round(rawDist * 1000)) : Math.round(session.gpsDistanceM || 0)
    const avgKmh = speedKmhFrom(distM, totalElapsedSec)
    const zSec = session.hrSamples.length ? zoneDistribution(session.hrSamples, S.cardioProfile) : [0, 0, 0, 0, 0]
    const totalZ = zSec.reduce((a, b) => a + b, 0) || 1
    return (
      <div className="cardio-player">
        <div className="cp-cardio-top">
          <button type="button" className="iconbtn" aria-label={t('Back')} onClick={() => setFinishing(false)}>
            <Icon name="chevronLeft" />
          </button>
          <div className="cp-cardio-title">{t('Finish cardio')}</div>
          <div style={{ width: 36 }} />
        </div>
        <div className="cp-finish-card">
          <div className="card" style={{ padding: 14 }}>
            <div style={{ fontWeight: 700, fontSize: 18 }}>{session.name}</div>
            <div className="dim" style={{ marginTop: 4 }}>
              {t(sportMeta.label)} · {fmtDuration(totalElapsedSec)}
              {avgKmh > 0 ? ` · ${fmtPaceForSport(avgKmh, session.sport)}` : ''}
              {session.elevationGainM > 0 ? ` · +${Math.round(session.elevationGainM)} m` : ''}
            </div>
          </div>

          <div className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <label style={{ fontSize: 13, fontWeight: 600 }}>
              {useMetres ? t('Total distance (m)') : t('Total distance (km)')}
            </label>
            <input
              type="number"
              inputMode="decimal"
              className="inp"
              placeholder={useMetres ? '2000' : '5.0'}
              value={distInput}
              onChange={e => setDistInput(e.target.value)}
            />

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label style={{ fontSize: 12 }} className="dim">{t('Calories')}</label>
                <input type="number" inputMode="numeric" className="inp" placeholder="250" value={calInput} onChange={e => setCalInput(e.target.value)} />
              </div>
              <div>
                <label style={{ fontSize: 12 }} className="dim">{t('Avg Watts')}</label>
                <input type="number" inputMode="numeric" className="inp" placeholder="210" value={wattsInput} onChange={e => setWattsInput(e.target.value)} />
              </div>
            </div>

            {!session.hrSamples.length && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 12 }} className="dim">{t('Avg HR (bpm)')}</label>
                  <input type="number" inputMode="numeric" className="inp" placeholder="145" value={manualAvgHr} onChange={e => setManualAvgHr(e.target.value)} />
                </div>
                <div>
                  <label style={{ fontSize: 12 }} className="dim">{t('Max HR (bpm)')}</label>
                  <input type="number" inputMode="numeric" className="inp" placeholder="175" value={manualMaxHr} onChange={e => setManualMaxHr(e.target.value)} />
                </div>
              </div>
            )}

            <label style={{ fontSize: 13, fontWeight: 600 }}>{t('Note')}</label>
            <input
              type="text"
              className="inp"
              placeholder={t('How did it feel?')}
              value={noteInput}
              onChange={e => setNoteInput(e.target.value)}
            />
          </div>

          {session.hrSamples.length > 0 && (
            <div className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontWeight: 600 }}>{t('Heart rate zones')}</div>
              <CardioHrChart samples={session.hrSamples} profile={S.cardioProfile} height={90} />
              <div className="cp-zone-bars">
                {zones.map((z, idx) => (
                  <div className="cp-zone-bar-row" key={z.z}>
                    <span style={{ fontWeight: 700, color: z.color }}>Z{z.z}</span>
                    <div className="cp-zone-track">
                      <div className="cp-zone-fill" style={{ width: `${Math.round((zSec[idx] / totalZ) * 100)}%`, background: z.color }} />
                    </div>
                    <span className="dim" style={{ textAlign: 'right' }}>{fmtDuration(zSec[idx])}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: 10 }}>
            <Button variant="ghost" style={{ flex: 1 }} onClick={() => stopCardioNotification().then(() => discard()).then(() => setFinishing(false))}>
              {t('Discard')}
            </Button>
            <Button variant="primary" style={{ flex: 2 }} onClick={handleSaveFinish}>
              {t('Save session')}
            </Button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="cardio-player">
      <div className="cp-cardio-top">
        <button type="button" className="iconbtn" aria-label={t('Minimize')} onClick={() => setOpen(false)}>
          <Icon name="chevronDown" />
        </button>
        <div className="cp-cardio-title">{session.name}</div>
        <button
          type="button"
          className={'cp-ble-btn' + (session.bleState === 'connected' ? ' on' : '')}
          onClick={handleScanBle}
          disabled={scanning}
        >
          <Icon name="heart" />
          <span>
            {session.currentBpm
              ? `${session.currentBpm}`
              : scanning
                ? t('Scanning…')
                : session.bleState === 'connecting'
                  ? '…'
                  : 'Polar'}
          </span>
        </button>
      </div>

      {bleDevices && (
        <div className="cp-ble-list" style={{ margin: '10px auto 0' }}>
          <div style={{ fontSize: 13, fontWeight: 600 }}>{t('Select HR strap')}</div>
          {bleDevices.map(d => (
            <Button key={d.address} variant="secondary" onClick={() => handleConnectDevice(d)}>
              {d.name} ({d.address.slice(-5)})
            </Button>
          ))}
          <Button variant="ghost" onClick={() => setBleDevices(null)}>{t('Cancel')}</Button>
        </div>
      )}

      <div className="cp-cardio-main">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div className={'cp-phase-badge ' + (step?.kind || 'work')}>
            <span>{step?.label || t(KIND_LABELS[step?.kind] || 'Work')}</span>
            {step?.totalRounds > 1 && <span>· {step.round}/{step.totalRounds}</span>}
          </div>
          {canGps && (
            <button
              type="button"
              className={'cp-ble-btn' + (session.gpsEnabled ? ' on' : '')}
              onClick={() => setGpsEnabled(!session.gpsEnabled)}
              style={{ borderColor: session.gpsEnabled ? '#30d158' : undefined, color: session.gpsEnabled ? '#30d158' : undefined }}
            >
              GPS {session.gpsDistanceM > 0 ? `${(session.gpsDistanceM / 1000).toFixed(2)} km` : (session.gpsEnabled ? 'ON' : 'OFF')}
            </button>
          )}
        </div>

        <div className="cp-ring-wrap">
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r={R} stroke="rgba(255,255,255,0.1)" strokeWidth="6" fill="none" />
            {frac != null && (
              <circle
                cx="50"
                cy="50"
                r={R}
                stroke={step?.kind === 'rest' ? '#30d158' : step?.kind === 'work' ? '#ff453a' : '#64d2ff'}
                strokeWidth="6"
                strokeLinecap="round"
                fill="none"
                strokeDasharray={C}
                strokeDashoffset={C * (1 - frac)}
              />
            )}
          </svg>
          <div className="cp-ring-center">
            <div className="cp-clock-big">{fmtDuration(remainingSec)}</div>
            <div className="cp-clock-sub">
              {t('Total')} {fmtDuration(totalElapsedSec)}
              {step?.distanceM > 0 ? ` · ${step.distanceM} m` : ''}
            </div>
          </div>
        </div>

        <div className="cp-hr-panel" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <div className="dim" style={{ fontSize: 12 }}>
                {step?.targetType === 'zone' && step?.targetZone
                  ? t('Target: Zone {0}', step.targetZone)
                  : t('Heart rate')}
              </div>
              <div className="cp-hr-bpm">
                {session.currentBpm ? `${session.currentBpm} bpm` : '– bpm'}
              </div>
              {zStatus && (
                <div style={{ fontSize: 12, fontWeight: 600, color: zStatus === 'in' ? '#30d158' : '#ffd60a' }}>
                  {zStatus === 'in' ? t('In target zone') : zStatus === 'below' ? t('Push harder') : t('Ease off')}
                </div>
              )}
            </div>
            {curZone && (
              <div className="cp-hr-zone-pill" style={{ background: curZone.color }}>
                Z{curZone.z} · {t(curZone.name)}
              </div>
            )}
          </div>
          {recentHrSamples.length >= 2 && (
            <CardioHrChart samples={recentHrSamples} profile={S.cardioProfile} height={44} compact />
          )}
        </div>

        {next && (
          <div className="cp-next-box">
            <span>{t('Next')}: {next.label || t(KIND_LABELS[next.kind] || 'Work')}</span>
            <span>
              {next.durationSec > 0 ? fmtDuration(next.durationSec) : ''}
              {next.targetType === 'zone' && next.targetZone ? ` · Z${next.targetZone}` : ''}
            </span>
          </div>
        )}
      </div>

      <div className="cp-cardio-controls">
        <Button variant="secondary" onClick={() => (session.pausedAt ? resume() : pause())}>
          {session.pausedAt ? t('Resume') : t('Pause')}
        </Button>
        <Button variant="secondary" onClick={() => nextStep()}>
          {t('Next')}
        </Button>
        <Button variant="primary" onClick={() => setFinishing(true)}>
          {t('Finish')}
        </Button>
      </div>
    </div>
  )
}
