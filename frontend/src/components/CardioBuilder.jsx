import { useState } from 'react'
import { t } from '../lib/i18n.js'
import { CARDIO_SPORTS, CARDIO_SPORT_META, fmtDuration, plannedTotals } from '../lib/cardio-intervals.js'
import Icon from './Icon.jsx'
import { Button } from './ui.jsx'

const KIND_OPTS = [
  { id: 'warmup', label: 'Warm-up' },
  { id: 'work', label: 'Effort' },
  { id: 'rest', label: 'Recovery' },
  { id: 'cooldown', label: 'Cool-down' },
]

function makeLeaf(kind = 'work', durationSec = 60, targetZone = 4) {
  return { kind, durationSec, distanceM: 0, targetType: 'zone', targetZone, label: '' }
}

function makeRepeat(count = 6) {
  return {
    kind: 'repeat',
    count,
    steps: [makeLeaf('work', 30, 5), makeLeaf('rest', 30, 2)],
  }
}

function LeafEditor({ block, onChange, onRemove }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 8, borderRadius: 10, background: 'rgba(255,255,255,0.04)' }}>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <select className="inp" style={{ flex: 1 }} value={block.kind} onChange={e => onChange({ ...block, kind: e.target.value })}>
          {KIND_OPTS.map(k => <option key={k.id} value={k.id}>{t(k.label)}</option>)}
        </select>
        <select className="inp" style={{ width: 74 }} value={block.targetZone || 0} onChange={e => {
          const z = Number(e.target.value)
          onChange({ ...block, targetType: z > 0 ? 'zone' : 'none', targetZone: z > 0 ? z : undefined })
        }}>
          <option value={0}>–</option>
          {[1, 2, 3, 4, 5].map(z => <option key={z} value={z}>Z{z}</option>)}
        </select>
        {onRemove && (
          <button type="button" className="iconbtn" aria-label={t('Delete')} onClick={onRemove}>
            <Icon name="trash" />
          </button>
        )}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1.2fr', gap: 6 }}>
        <div>
          <label className="dim" style={{ fontSize: 11 }}>{t('Seconds')}</label>
          <input type="number" className="inp" min="0" value={block.durationSec ?? 0} onChange={e => onChange({ ...block, durationSec: Math.max(0, Number(e.target.value) || 0) })} />
        </div>
        <div>
          <label className="dim" style={{ fontSize: 11 }}>{t('Distance (m)')}</label>
          <input type="number" className="inp" min="0" value={block.distanceM ?? 0} onChange={e => onChange({ ...block, distanceM: Math.max(0, Number(e.target.value) || 0) })} />
        </div>
        <div>
          <label className="dim" style={{ fontSize: 11 }}>{t('Label')}</label>
          <input type="text" className="inp" placeholder={t('Optional')} value={block.label || ''} onChange={e => onChange({ ...block, label: e.target.value })} />
        </div>
      </div>
    </div>
  )
}

/**
 * Multi-block structured cardio workout builder supporting warmup, work, rest, cooldown,
 * and nested repeat groups (e.g. 2x(8x30/30), pyramids, or distance pieces like 4x500m).
 */
export default function CardioBuilder({ initialPlan, onSave, onCancel }) {
  const [name, setName] = useState(initialPlan?.name || '')
  const [sport, setSport] = useState(initialPlan?.sport || 'run')
  const [note, setNote] = useState(initialPlan?.note || '')
  const [blocks, setBlocks] = useState(() => {
    if (Array.isArray(initialPlan?.blocks) && initialPlan.blocks.length) {
      return JSON.parse(JSON.stringify(initialPlan.blocks))
    }
    return [makeLeaf('warmup', 300, 1), makeRepeat(6), makeLeaf('cooldown', 300, 1)]
  })

  const totals = plannedTotals(blocks)

  const updateAt = (idx, next) => setBlocks(bs => bs.map((b, i) => (i === idx ? next : b)))
  const removeAt = idx => setBlocks(bs => bs.filter((_, i) => i !== idx))
  const moveAt = (idx, dir) => setBlocks(bs => {
    const j = idx + dir
    if (j < 0 || j >= bs.length) return bs
    const copy = [...bs]
    const tmp = copy[idx]
    copy[idx] = copy[j]
    copy[j] = tmp
    return copy
  })

  const handleSave = () => {
    const meta = CARDIO_SPORT_META[sport] || CARDIO_SPORT_META.run
    onSave({
      id: initialPlan?.id || `cp_${Date.now()}`,
      name: name.trim() || `${t(meta.label)} (${fmtDuration(totals.totalSec)})`,
      sport,
      note: note.trim(),
      blocks,
    })
  }

  return (
    <div className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ fontWeight: 700 }}>{t('Build interval session')}</div>
        <span className="dim" style={{ fontSize: 12 }}>
          {fmtDuration(totals.totalSec)} · {totals.steps} {t('blocks')}
        </span>
      </div>

      <input
        className="inp"
        placeholder={t('Session name (e.g. 30/30 VMA)')}
        value={name}
        onChange={e => setName(e.target.value)}
      />

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 8 }}>
        <select className="inp" value={sport} onChange={e => setSport(e.target.value)}>
          {CARDIO_SPORTS.map(sp => (
            <option key={sp} value={sp}>{t(CARDIO_SPORT_META[sp].label)}</option>
          ))}
        </select>
        <input
          className="inp"
          placeholder={t('Note')}
          value={note}
          onChange={e => setNote(e.target.value)}
        />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {blocks.map((b, idx) => (
          <div key={idx} style={{ border: '1px solid var(--line, rgba(255,255,255,0.1))', borderRadius: 12, padding: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 12 }}>
                {b.kind === 'repeat' ? `${t('Repeats')} (${b.count}×)` : t(KIND_OPTS.find(k => k.id === b.kind)?.label || 'Effort')}
              </strong>
              <div style={{ display: 'flex', gap: 4 }}>
                <button type="button" className="iconbtn" aria-label={t('Up')} onClick={() => moveAt(idx, -1)} disabled={idx === 0}>↑</button>
                <button type="button" className="iconbtn" aria-label={t('Down')} onClick={() => moveAt(idx, 1)} disabled={idx === blocks.length - 1}>↓</button>
                <button type="button" className="iconbtn" aria-label={t('Delete')} onClick={() => removeAt(idx)}>
                  <Icon name="trash" />
                </button>
              </div>
            </div>

            {b.kind === 'repeat' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <label className="dim" style={{ fontSize: 12 }}>{t('Repeats')}</label>
                  <input
                    type="number"
                    className="inp"
                    style={{ width: 80 }}
                    min="1"
                    max="50"
                    value={b.count}
                    onChange={e => updateAt(idx, { ...b, count: Math.max(1, Math.min(50, Number(e.target.value) || 1)) })}
                  />
                </div>
                {(b.steps || []).map((st, si) => (
                  <LeafEditor
                    key={si}
                    block={st}
                    onChange={nextStep => {
                      const nextSteps = b.steps.map((x, xi) => (xi === si ? nextStep : x))
                      updateAt(idx, { ...b, steps: nextSteps })
                    }}
                    onRemove={b.steps.length > 1 ? () => {
                      updateAt(idx, { ...b, steps: b.steps.filter((_, xi) => xi !== si) })
                    } : null}
                  />
                ))}
                <Button variant="ghost" onClick={() => updateAt(idx, { ...b, steps: [...(b.steps || []), makeLeaf('rest', 30, 2)] })}>
                  + {t('Add step')}
                </Button>
              </div>
            ) : (
              <LeafEditor block={b} onChange={next => updateAt(idx, next)} />
            )}
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <Button variant="secondary" onClick={() => setBlocks(bs => [...bs, makeLeaf('work', 60, 4)])}>+ {t('Effort')}</Button>
        <Button variant="secondary" onClick={() => setBlocks(bs => [...bs, makeLeaf('rest', 60, 1)])}>+ {t('Recovery')}</Button>
        <Button variant="secondary" onClick={() => setBlocks(bs => [...bs, makeRepeat(4)])}>+ {t('Repeats')}</Button>
      </div>

      <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
        <Button variant="ghost" style={{ flex: 1 }} onClick={onCancel}>{t('Cancel')}</Button>
        <Button variant="primary" style={{ flex: 1 }} onClick={handleSave}>{t('Save')}</Button>
      </div>
    </div>
  )
}
