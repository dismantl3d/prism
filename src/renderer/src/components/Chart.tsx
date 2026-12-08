import { useMemo, useState } from 'react'
import type { ChartSpec, SheetData } from '@shared/types'

/** Pull labels and numeric series out of a sheet for a chart. Row 0 is the header. */
export function chartData(sheet: SheetData, spec: ChartSpec) {
  const cell = (r: number, c: number): string => sheet.cells[`${r},${c}`]?.v ?? ''
  let last = 0
  for (const k of Object.keys(sheet.cells)) {
    const [r, c] = k.split(',').map(Number)
    if ((c === spec.x || spec.y.includes(c)) && sheet.cells[k].v.trim()) last = Math.max(last, r)
  }
  const num = (s: string): number => Number(s.replace(/[^0-9.eE+-]/g, ''))
  const rows: number[] = []
  for (let r = 1; r <= last; r++) if (cell(r, spec.x).trim() || spec.y.some((c) => cell(r, c).trim())) rows.push(r)
  return {
    labels: rows.map((r) => cell(r, spec.x)),
    series: spec.y.map((c) => ({ name: cell(0, c) || `Column ${c + 1}`, values: rows.map((r) => num(cell(r, c))) }))
  }
}

const W = 640
const H = 320
const PAD = { l: 52, r: 16, t: 16, b: 52 }

function niceMax(v: number): number {
  if (v <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(v))
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v) ?? v
}
const fmt = (v: number): string =>
  Math.abs(v) >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `${+(v / 1e3).toFixed(1)}k` : `${+v.toFixed(2)}`

/**
 * A chart drawn from a sheet: thin marks, recessive grid, categorical hues in fixed order,
 * a legend when there is more than one series, and a tooltip on every mark.
 */
export function Chart({ sheet, spec }: { sheet: SheetData; spec: ChartSpec }) {
  const { labels, series } = useMemo(() => chartData(sheet, spec), [sheet, spec])
  const [tip, setTip] = useState<{ x: number; y: number; lines: string[] } | null>(null)
  const color = (i: number): string => `var(--series-${(i % 8) + 1})`
  const valid = series.filter((s) => s.values.some((v) => Number.isFinite(v)))
  if (!labels.length || !valid.length) {
    return <p className="muted chart-empty">This chart has no numbers to draw yet. Check its value columns.</p>
  }
  const show = (e: React.MouseEvent, lines: string[]): void => {
    const box = (e.currentTarget.closest('.chart') as HTMLElement).getBoundingClientRect()
    setTip({ x: e.clientX - box.left, y: e.clientY - box.top, lines })
  }
  const pw = W - PAD.l - PAD.r
  const ph = H - PAD.t - PAD.b
  const all = valid.flatMap((s) => s.values.filter(Number.isFinite))
  const max = niceMax(Math.max(0, ...all))
  const min = Math.min(0, ...all)
  const span = max - min || 1
  const yOf = (v: number): number => PAD.t + ph - ((v - min) / span) * ph
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => min + f * span)
  const step = Math.max(1, Math.ceil(labels.length / 12))

  let body: React.ReactNode
  let pieLabels: string[] = labels
  if (spec.type === 'pie' || spec.type === 'donut') {
    // Past seven slices, the rest fold into "Other": hues are never cycled.
    let values = valid[0].values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0))
    pieLabels = [...labels]
    if (values.length > 8) {
      const order = values.map((v, i) => i).sort((a, b) => values[b] - values[a])
      const keep = order.slice(0, 7)
      const rest = order.slice(7).reduce((a, i) => a + values[i], 0)
      pieLabels = [...keep.map((i) => labels[i]), 'Other']
      values = [...keep.map((i) => values[i]), rest]
    }
    const total = values.reduce((a, b) => a + b, 0) || 1
    const cx = W / 2
    const cy = H / 2
    const r = H / 2 - 18
    const inner = spec.type === 'donut' ? r * 0.58 : 0
    let a0 = -Math.PI / 2
    body = values.map((v, i) => {
      const a1 = a0 + (v / total) * Math.PI * 2
      const large = a1 - a0 > Math.PI ? 1 : 0
      const p = (rad: number, ang: number): string => `${cx + rad * Math.cos(ang)} ${cy + rad * Math.sin(ang)}`
      const d = inner
        ? `M ${p(r, a0)} A ${r} ${r} 0 ${large} 1 ${p(r, a1)} L ${p(inner, a1)} A ${inner} ${inner} 0 ${large} 0 ${p(inner, a0)} Z`
        : `M ${cx} ${cy} L ${p(r, a0)} A ${r} ${r} 0 ${large} 1 ${p(r, a1)} Z`
      a0 = a1
      return (
        <path
          key={i}
          d={d}
          fill={color(i)}
          className="mark"
          onMouseMove={(e) => show(e, [pieLabels[i], `${fmt(v)} (${Math.round((v / total) * 100)}%)`])}
          onMouseLeave={() => setTip(null)}
        />
      )
    })
  } else if (spec.type === 'hbar') {
    const bandH = ph / labels.length
    const barH = Math.max(2, (bandH * 0.7) / valid.length - 2)
    const xOf = (v: number): number => PAD.l + 60 + ((v - min) / span) * (pw - 60)
    body = (
      <>
        {labels.map((l, i) => (
          <text key={`l${i}`} x={PAD.l + 54} y={PAD.t + bandH * i + bandH / 2} className="axis-label" textAnchor="end" dominantBaseline="middle">
            {l.length > 14 ? `${l.slice(0, 13)}…` : l}
          </text>
        ))}
        {valid.map((s, si) =>
          s.values.map((v, i) => {
            const y = PAD.t + bandH * i + bandH * 0.15 + si * (barH + 2)
            const x0 = xOf(Math.max(0, min))
            const w = Math.max(0, xOf(v) - x0)
            return (
              <rect
                key={`${si}-${i}`}
                x={x0}
                y={y}
                width={w}
                height={barH}
                rx={Math.min(4, barH / 2)}
                fill={color(si)}
                className="mark"
                onMouseMove={(e) => show(e, [labels[i], `${s.name}: ${fmt(v)}`])}
                onMouseLeave={() => setTip(null)}
              />
            )
          })
        )}
      </>
    )
  } else {
    const band = pw / labels.length
    const xMid = (i: number): number => PAD.l + band * i + band / 2
    const grid = ticks.map((t, i) => (
      <g key={`t${i}`}>
        <line x1={PAD.l} x2={W - PAD.r} y1={yOf(t)} y2={yOf(t)} className="grid" />
        <text x={PAD.l - 8} y={yOf(t)} className="axis-label" textAnchor="end" dominantBaseline="middle">
          {fmt(t)}
        </text>
      </g>
    ))
    const xLabels = labels.map((l, i) =>
      i % step === 0 ? (
        <text key={`x${i}`} x={xMid(i)} y={H - PAD.b + 18} className="axis-label" textAnchor="middle">
          {l.length > 12 ? `${l.slice(0, 11)}…` : l}
        </text>
      ) : null
    )
    let marks: React.ReactNode
    if (spec.type === 'bar') {
      const barW = Math.max(2, (band * 0.72) / valid.length - 2)
      marks = valid.map((s, si) =>
        s.values.map((v, i) => {
          const x = PAD.l + band * i + band * 0.14 + si * (barW + 2)
          const y = yOf(Math.max(v, 0))
          const h = Math.abs(yOf(v) - yOf(0))
          return (
            <rect
              key={`${si}-${i}`}
              x={x}
              y={y}
              width={barW}
              height={Math.max(0, h)}
              rx={Math.min(4, barW / 2)}
              fill={color(si)}
              className="mark"
              onMouseMove={(e) => show(e, [labels[i], ...valid.map((x2) => `${x2.name}: ${fmt(x2.values[i])}`)])}
              onMouseLeave={() => setTip(null)}
            />
          )
        })
      )
    } else if (spec.type === 'scatter') {
      marks = valid.map((s, si) =>
        s.values.map((v, i) => (
          <circle
            key={`${si}-${i}`}
            cx={xMid(i)}
            cy={yOf(v)}
            r={5}
            fill={color(si)}
            className="mark dot"
            onMouseMove={(e) => show(e, [labels[i], `${s.name}: ${fmt(v)}`])}
            onMouseLeave={() => setTip(null)}
          />
        ))
      )
    } else {
      marks = valid.map((s, si) => {
        const pts = s.values.map((v, i) => `${xMid(i)},${yOf(Number.isFinite(v) ? v : 0)}`)
        return (
          <g key={si}>
            {spec.type === 'area' && (
              <polygon points={`${xMid(0)},${yOf(0)} ${pts.join(' ')} ${xMid(labels.length - 1)},${yOf(0)}`} fill={color(si)} opacity={0.16} />
            )}
            <polyline points={pts.join(' ')} fill="none" stroke={color(si)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          </g>
        )
      })
      // One hover column per label: a crosshair and every series' value.
      marks = (
        <>
          {marks}
          {labels.map((l, i) => (
            <rect
              key={`h${i}`}
              x={PAD.l + band * i}
              y={PAD.t}
              width={band}
              height={ph}
              fill="transparent"
              className="hover-col"
              onMouseMove={(e) => show(e, [l, ...valid.map((s) => `${s.name}: ${fmt(s.values[i])}`)])}
              onMouseLeave={() => setTip(null)}
            />
          ))}
        </>
      )
    }
    body = (
      <>
        {grid}
        <line x1={PAD.l} x2={W - PAD.r} y1={yOf(0)} y2={yOf(0)} className="baseline" />
        {marks}
        {xLabels}
      </>
    )
  }

  const legend = spec.type === 'pie' || spec.type === 'donut' ? pieLabels : valid.length > 1 ? valid.map((s) => s.name) : []
  return (
    <figure className="chart">
      <figcaption>{spec.title}</figcaption>
      {legend.length > 0 && (
        <ul className="chart-legend">
          {legend.map((name, i) => (
            <li key={i}>
              <i style={{ background: color(i) }} />
              {name}
            </li>
          ))}
        </ul>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${spec.title}: ${spec.type} chart of ${valid.map((s) => s.name).join(', ')}`}>
        {body}
      </svg>
      {tip && (
        <div className="chart-tip" style={{ left: tip.x + 12, top: tip.y + 12 }}>
          {tip.lines.map((l, i) => (i === 0 ? <strong key={i}>{l}</strong> : <span key={i}>{l}</span>))}
        </div>
      )}
    </figure>
  )
}
