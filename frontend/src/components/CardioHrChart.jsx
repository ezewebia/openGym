import { useMemo } from 'react'
import { computeZones, zoneForBpm } from '../lib/cardio-zones.js'

/**
 * Lightweight SVG heart-rate curve colored by Z1-Z5.
 * Accepts `samples` as `[[tsMs, bpm], ...]` or `[bpm, ...]`.
 * Works both as a compact live sparkline (`compact={true}`) and as a full session trace.
 */
export default function CardioHrChart({ samples, profile, height = 96, compact = false }) {
  const zones = useMemo(() => computeZones(profile), [profile])
  const pts = useMemo(() => {
    if (!Array.isArray(samples) || samples.length < 2) return []
    const normalized = samples
      .map((s, i) => (Array.isArray(s) ? { t: Number(s[0]) || i, bpm: Number(s[1]) } : { t: i, bpm: Number(s) }))
      .filter(p => Number.isFinite(p.bpm) && p.bpm >= 25 && p.bpm <= 250)
    if (normalized.length < 2) return []
    // Limit SVG segments for smooth rendering
    const step = Math.max(1, Math.floor(normalized.length / 80))
    return normalized.filter((_, i) => i % step === 0 || i === normalized.length - 1)
  }, [samples])

  if (pts.length < 2) return null

  const W = 320
  const H = height
  const padX = compact ? 4 : 8
  const padY = compact ? 6 : 12
  const minBpm = Math.max(40, Math.min(...pts.map(p => p.bpm)) - 6)
  const maxBpm = Math.min(230, Math.max(...pts.map(p => p.bpm)) + 6)
  const span = Math.max(10, maxBpm - minBpm)
  const t0 = pts[0].t
  const tSpan = Math.max(1, pts[pts.length - 1].t - t0)

  const xOf = t => padX + ((t - t0) / tSpan) * (W - padX * 2)
  const yOf = bpm => H - padY - ((bpm - minBpm) / span) * (H - padY * 2)

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      style={{ width: '100%', height, display: 'block' }}
      role="img"
      aria-label="Heart rate trace"
    >
      {!compact && zones.map(z => {
        if (z.minBpm < minBpm || z.minBpm > maxBpm) return null
        const y = yOf(z.minBpm)
        return (
          <line
            key={z.z}
            x1={padX}
            x2={W - padX}
            y1={y}
            y2={y}
            stroke={z.color}
            strokeOpacity="0.2"
            strokeDasharray="3 3"
            strokeWidth="1"
          />
        )
      })}
      {pts.slice(0, -1).map((p, i) => {
        const next = pts[i + 1]
        const z = zoneForBpm((p.bpm + next.bpm) / 2, profile)
        const stroke = z ? z.color : '#8e8e93'
        return (
          <line
            key={i}
            x1={xOf(p.t)}
            y1={yOf(p.bpm)}
            x2={xOf(next.t)}
            y2={yOf(next.bpm)}
            stroke={stroke}
            strokeWidth={compact ? 2.2 : 2.5}
            strokeLinecap="round"
          />
        )
      })}
      {compact && (() => {
        const last = pts[pts.length - 1]
        const z = zoneForBpm(last.bpm, profile)
        return (
          <circle
            cx={xOf(last.t)}
            cy={yOf(last.bpm)}
            r="3.2"
            fill={z ? z.color : '#ff453a'}
          />
        )
      })()}
    </svg>
  )
}
