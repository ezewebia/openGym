import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useCardioSession } from '../store/useCardioSession.js'
import { t } from '../lib/i18n.js'
import { todayISO } from '../lib/format.ts'
import { cardioPlansOnWeekday, activeCardioProgrammeStatus } from '../lib/cardio-programmes.js'
import { fmtDuration, fmtPaceForSport, speedKmhFrom } from '../lib/cardio-intervals.js'
import Icon from './Icon.jsx'
import { Button } from './ui.jsx'

export default function CardioHomeCard() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const live = useCardioSession(s => s.session)
  const startLive = useCardioSession(s => s.start)
  const setLiveOpen = useCardioSession(s => s.setOpen)

  const today = new Date().getDay()
  const plannedToday = cardioPlansOnWeekday(S, today)
  const prog = activeCardioProgrammeStatus(S, todayISO())
  const sessions = Array.isArray(S?.cardioSessions) ? S.cardioSessions : []
  const last = sessions[0] || null
  const lastSpeed = last ? speedKmhFrom(last.distanceM, last.durationSec) : 0

  return (
    <div className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
          <Icon name="figureRun" />
          <span>{t('Cardio & Intervals')}</span>
        </div>
        <button
          type="button"
          className="link"
          style={{ fontSize: 13 }}
          onClick={() => nav('/cardio')}
        >
          {t('Open')} →
        </button>
      </div>

      {live ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div>
            <div style={{ fontWeight: 600 }}>{live.name}</div>
            <div className="dim" style={{ fontSize: 12 }}>
              {live.currentBpm ? `♥ ${live.currentBpm} bpm · ` : ''}
              {t('Live session in progress')}
            </div>
          </div>
          <Button variant="primary" onClick={() => setLiveOpen(true)}>{t('Resume')}</Button>
        </div>
      ) : plannedToday.length > 0 ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div>
            <div style={{ fontWeight: 600 }}>{plannedToday[0].name}</div>
            <div className="dim" style={{ fontSize: 12 }}>{t('Planned for today')}</div>
          </div>
          <Button variant="primary" onClick={() => startLive(plannedToday[0])}>{t('Start')}</Button>
        </div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div className="dim" style={{ fontSize: 13 }}>
            {last
              ? `${last.name} · ${fmtDuration(last.durationSec)}${lastSpeed > 0 ? ` · ${fmtPaceForSport(lastSpeed, last.sport)}` : ''}`
              : prog
                ? `${prog.programme.name} · ${t('Week {0} of {1}', prog.week, prog.totalWeeks)}`
                : t('Run, Airbike, Rowing & SkiErg intervals with Polar HR.')}
          </div>
          <Button variant="secondary" onClick={() => nav('/cardio')}>{t('Start')}</Button>
        </div>
      )}
    </div>
  )
}
