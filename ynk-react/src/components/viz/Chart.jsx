import { useEffect, useId, useMemo, useRef, useState } from 'react'
import DataTable from './DataTable'
import DownloadGate from './DownloadGate'
import vizCopy from './copy'
import { SERIES_COLORS, csvHref, formatNumber, linear, niceTicks, slugify, withUnit } from './scale'

const DASHED = new Set(['estimate', 'forecast', 'scenario', 'target'])
const safeHttps = (url) => {
  try { return new URL(url).protocol === 'https:' ? url : null } catch { return null }
}

function useWidth(ref, initial = 680) {
  const [width, setWidth] = useState(initial)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(260, Math.round(entry.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return width
}

// Rounded data-end on the side away from the baseline.
function barPath(x, y0, y1, w) {
  const up = y1 < y0
  const h = Math.abs(y1 - y0)
  const r = Math.min(4, w / 2, h)
  const top = Math.min(y0, y1)
  const bottom = Math.max(y0, y1)
  if (h < 0.5) return ''
  return up
    ? `M${x},${bottom}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${bottom}Z`
    : `M${x},${top}V${bottom - r}Q${x},${bottom} ${x + r},${bottom}H${x + w - r}Q${x + w},${bottom} ${x + w},${bottom - r}V${top}Z`
}

// Splits a series into path segments so missing values (null) show as gaps.
function linePath(points) {
  let d = ''
  let open = false
  points.forEach((p) => {
    if (!p) { open = false; return }
    d += `${open ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`
    open = true
  })
  return d
}

export default function Chart({ block, language = 'en', datasetHref }) {
  const c = vizCopy(language)
  const wrapRef = useRef(null)
  const width = useWidth(wrapRef)
  const [hover, setHover] = useState(null)
  const [showData, setShowData] = useState(false)
  const uid = useId()

  const { kind = 'line', title, labels = [], series = [], y = {}, x = {}, claim = 'observed', source, caption } = block
  const unit = y.unit || ''
  const n = labels.length
  const isLine = kind === 'line'
  const isStacked = kind === 'stacked-bar'
  const height = width < 480 ? 240 : 300

  const geo = useMemo(() => {
    const all = series.flatMap((s) => s.values).filter((v) => v != null)
    let lo
    let hi
    if (isStacked) {
      lo = 0
      hi = Math.max(0, ...labels.map((_, i) => series.reduce((sum, s) => sum + (s.values[i] || 0), 0)))
    } else if (isLine) {
      lo = Math.min(...all)
      hi = Math.max(...all)
      if (lo >= 0 && lo < hi * 0.6) lo = 0
    } else {
      lo = Math.min(0, ...all)
      hi = Math.max(0, ...all)
    }
    const ticks = niceTicks(lo, hi, height < 260 ? 4 : 5)
    const tickText = ticks.map((t) => withUnit(formatNumber(t, language, { compact: true }), unit === '%' ? '%' : ''))
    const direct = isLine && series.length <= 4 && width >= 520
    const left = Math.min(90, Math.max(...tickText.map((t) => t.length)) * 7 + 14)
    const right = direct ? 136 : 16
    const top = 12
    const bottom = 30
    const plotW = Math.max(40, width - left - right)
    const plotH = height - top - bottom
    const yScale = linear(ticks[0], ticks[ticks.length - 1], top + plotH, top)
    const band = plotW / Math.max(n, 1)
    const xAt = (i) => left + band * (i + 0.5)
    const maxLabel = Math.max(...labels.map((l) => String(l).length), 1)
    const every = Math.max(1, Math.ceil((maxLabel * 6.6 + 10) / band))
    return { ticks, tickText, direct, left, right, top, bottom, plotW, plotH, yScale, band, xAt, every }
  }, [series, labels, isLine, isStacked, height, width, language, unit, n])

  const { ticks, tickText, direct, left, top, plotW, plotH, yScale, band, xAt, every } = geo
  const base = yScale(Math.max(ticks[0], Math.min(0, ticks[ticks.length - 1])))
  const fmt = (v) => (v == null ? '-' : withUnit(formatNumber(v, language), unit))

  const marks = []
  if (isLine) {
    series.forEach((s, si) => {
      const pts = s.values.map((v, i) => (v == null ? null : [xAt(i), yScale(v)]))
      const color = SERIES_COLORS[si]
      marks.push(
        <path key={`l${si}`} d={linePath(pts)} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"
          strokeDasharray={DASHED.has(s.claim) ? '6 5' : undefined} />,
      )
      if (n <= 24) {
        pts.forEach((p, i) => p && marks.push(
          <circle key={`p${si}-${i}`} cx={p[0]} cy={p[1]} r={hover === i ? 5.5 : 4} fill={color} stroke="var(--viz-surface)" strokeWidth="2" />,
        ))
      }
    })
  } else if (isStacked) {
    const w = Math.min(band * 0.62, 72)
    labels.forEach((_, i) => {
      let acc = 0
      const lastIdx = series.reduce((last, s, si) => ((s.values[i] || 0) > 0 ? si : last), -1)
      series.forEach((s, si) => {
        const v = s.values[i] || 0
        if (v <= 0) return
        const y0 = yScale(acc)
        const y1 = yScale(acc + v)
        acc += v
        const gap = acc - v > 0 ? 2 : 0
        const d = si === lastIdx
          ? barPath(xAt(i) - w / 2, y0 - gap, y1, w)
          : `M${xAt(i) - w / 2},${y1}H${xAt(i) + w / 2}V${y0 - gap}H${xAt(i) - w / 2}Z`
        marks.push(<path key={`s${si}-${i}`} d={d} fill={SERIES_COLORS[si]} opacity={hover == null || hover === i ? 1 : 0.55} />)
      })
    })
  } else {
    const m = series.length
    const groupW = Math.min(band * 0.72, m * 56)
    const w = Math.max(2, (groupW - 2 * (m - 1)) / m)
    labels.forEach((_, i) => {
      series.forEach((s, si) => {
        const v = s.values[i]
        if (v == null) return
        const bx = xAt(i) - groupW / 2 + si * (w + 2)
        marks.push(<path key={`b${si}-${i}`} d={barPath(bx, base, yScale(v), w)} fill={SERIES_COLORS[si]}
          opacity={hover == null || hover === i ? 1 : 0.55} />)
      })
    })
  }

  // Direct labels at the line ends, nudged apart so they never overlap.
  let endLabels = []
  if (direct) {
    endLabels = series.map((s, si) => {
      const lastI = s.values.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0).pop()
      return { si, y: lastI == null ? top : yScale(s.values[lastI]), x: lastI == null ? left + plotW : xAt(lastI), name: s.name }
    }).sort((a, b) => a.y - b.y)
    for (let i = 1; i < endLabels.length; i++) {
      if (endLabels[i].y - endLabels[i - 1].y < 15) endLabels[i].y = endLabels[i - 1].y + 15
    }
  }

  const pick = (clientX) => {
    const rect = wrapRef.current?.querySelector('svg')?.getBoundingClientRect()
    if (!rect) return
    const px = ((clientX - rect.left) / rect.width) * width
    const i = Math.floor((px - left) / band)
    setHover(i >= 0 && i < n ? i : null)
  }
  const onKey = (e) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); setHover((h) => (h == null ? 0 : Math.min(n - 1, h + 1))) }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); setHover((h) => (h == null ? n - 1 : Math.max(0, h - 1))) }
    else if (e.key === 'Escape') setHover(null)
  }

  const tableRows = useMemo(() => [
    [x.label || '', ...series.map((s) => (unit ? `${s.name} (${unit})` : s.name))],
    ...labels.map((l, i) => [String(l), ...series.map((s) => (s.values[i] == null ? '' : formatNumber(s.values[i], language, { digits: 4 })))]),
  ], [x.label, series, labels, unit, language])
  const csvRows = useMemo(() => [
    [x.label || 'label', ...series.map((s) => s.name)],
    ...labels.map((l, i) => [String(l), ...series.map((s) => (s.values[i] == null ? '' : s.values[i]))]),
  ], [x.label, series, labels])

  const tipLeft = hover == null ? 0 : (xAt(hover) / width) * 100
  const tipFlip = hover != null && xAt(hover) > width * 0.6
  const tipText = hover == null ? '' : `${labels[hover]}: ${series.map((s) => `${s.name} ${fmt(s.values[hover])}`).join(', ')}`
  const sourceHref = source && safeHttps(source.href)

  return (
    <figure className="viz-chart" aria-labelledby={`${uid}-t`}>
      <div className="viz-head">
        <span className={`viz-claim viz-claim--${claim}`}>{c.claims[claim] || claim}</span>
        <strong id={`${uid}-t`} className="viz-title">{title}</strong>
        {y.label && <span className="viz-muted viz-ylabel">{y.label}{unit && unit !== '%' && !y.label.includes(unit) ? ` (${unit})` : ''}</span>}
      </div>
      {series.length > 1 && (
        <ul className="viz-legend">
          {series.map((s, si) => (
            <li key={s.name}>
              <span className={`viz-key${isLine ? ' viz-key--line' : ''}${DASHED.has(s.claim) ? ' viz-key--dash' : ''}`} style={{ '--k': SERIES_COLORS[si] }} aria-hidden="true" />
              {s.name}{s.claim && s.claim !== claim && !s.name.toLowerCase().includes((c.claims[s.claim] || s.claim).toLowerCase()) ? ` (${(c.claims[s.claim] || s.claim).toLowerCase()})` : ''}
            </li>
          ))}
        </ul>
      )}
      <div
        ref={wrapRef}
        className="viz-plot"
        tabIndex={0}
        aria-describedby={`${uid}-help`}
        onKeyDown={onKey}
        onPointerMove={(e) => pick(e.clientX)}
        onPointerDown={(e) => pick(e.clientX)}
        onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(null)}
        onBlur={() => setHover(null)}
      >
        <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} role="img" aria-label={title}>
          {ticks.map((t, i) => (
            <g key={t}>
              <line x1={left} x2={left + plotW} y1={yScale(t)} y2={yScale(t)} className={t === 0 ? 'viz-zero' : 'viz-grid'} />
              <text x={left - 8} y={yScale(t)} dy="0.32em" textAnchor="end" className="viz-tick">{tickText[i]}</text>
            </g>
          ))}
          {hover != null && (isLine
            ? <line x1={xAt(hover)} x2={xAt(hover)} y1={top} y2={top + plotH} className="viz-cross" />
            : <rect x={xAt(hover) - band / 2} y={top} width={band} height={plotH} className="viz-band" />)}
          {marks}
          {labels.map((l, i) => i % every === 0 && (
            <text key={i} x={xAt(i)} y={top + plotH + 20} textAnchor="middle" className="viz-tick">{l}</text>
          ))}
          {endLabels.map((l) => (
            <text key={l.si} x={l.x + 10} y={l.y} dy="0.32em" className="viz-direct">{l.name.length > 19 ? `${l.name.slice(0, 18)}.` : l.name}</text>
          ))}
        </svg>
        {hover != null && (
          <div className={`viz-tip${tipFlip ? ' flip' : ''}`} style={{ left: `${tipLeft}%` }} aria-hidden="true">
            <div className="viz-tip-h">{labels[hover]}</div>
            {series.map((s, si) => (
              <div key={s.name} className="viz-tip-row">
                <span className="viz-key" style={{ '--k': SERIES_COLORS[si] }} />
                <span>{s.name}</span>
                <strong>{fmt(s.values[hover])}</strong>
              </div>
            ))}
          </div>
        )}
        <p id={`${uid}-help`} className="viz-sr">{c.chartHelp}</p>
        <p className="viz-sr" aria-live="polite">{tipText}</p>
      </div>
      {showData && <DataTable rows={tableRows} caption={title} language={language} compact />}
      <figcaption className="viz-foot">
        {caption && <span className="viz-caption">{caption}</span>}
        {source && (
          <span>{c.source}: {sourceHref ? <a href={sourceHref} target="_blank" rel="noopener noreferrer nofollow">{source.text}</a> : source.text}</span>
        )}
        <span className="viz-actions">
          <button type="button" className="viz-btn" aria-expanded={showData} onClick={() => setShowData((v) => !v)}>
            {showData ? c.hideData : c.viewData}
          </button>
          <DownloadGate language={language}>
            <a className="viz-btn" href={csvHref(csvRows)} download={`${slugify(title)}.csv`}>{c.downloadCsv}</a>
          </DownloadGate>
          {datasetHref && <a className="viz-btn" href={datasetHref}>{c.dataset}</a>}
        </span>
      </figcaption>
    </figure>
  )
}
