// Small, dependency-free helpers for the YNK chart kit.

// Validated categorical order for the dark site surface (#131c31): lightness band, CVD and contrast checks pass.
// Assigned by series position in the block, never cycled; the validator caps a chart at 8 series.
export const SERIES_COLORS = ['#2a9fd6', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263']

const STEPS = [1, 2, 2.5, 5, 10]

// Round tick values ("nice numbers") that cover [min, max] in about `count` steps.
export function niceTicks(min, max, count = 5) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1]
  if (min === max) {
    const pad = Math.abs(min) || 1
    min -= pad
    max += pad
  }
  const raw = (max - min) / Math.max(count, 1)
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = STEPS.find((s) => s * mag >= raw) * mag
  const start = Math.floor(min / step) * step
  const end = Math.ceil(max / step) * step
  const ticks = []
  for (let v = start; v <= end + step / 2; v += step) ticks.push(Number(v.toPrecision(12)))
  return ticks
}

export const linear = (d0, d1, r0, r1) => (v) => (d1 === d0 ? (r0 + r1) / 2 : r0 + ((v - d0) / (d1 - d0)) * (r1 - r0))

export function formatNumber(value, language, opts = {}) {
  if (value == null || !Number.isFinite(value)) return '-'
  const abs = Math.abs(value)
  const digits = opts.digits ?? (abs >= 100 ? 0 : abs >= 10 ? 1 : 2)
  const compact = opts.compact && abs >= 10000
  return new Intl.NumberFormat(language, compact
    ? { notation: 'compact', maximumFractionDigits: 1 }
    : { maximumFractionDigits: digits }).format(value)
}

export function withUnit(text, unit) {
  if (!unit) return text
  if (unit === '%') return `${text}%`
  if (unit === '$' || unit === 'USD') return `$${text}`
  return `${text} ${unit}`
}

// Reads a number out of a table cell written for people: "$1,080,000", "-25%", "1 260,0", "+12.5%".
export function parseCellNumber(cell) {
  if (typeof cell !== 'string') return null
  const s = cell.replace(/[\s\u00a0\u202f]/g, '').replace(/[\u2212\u2013]/g, '-')
  if (!/^[+-]?[$\u20ac\u00a3]?[+-]?\d[\d.,]*(%|[a-zA-Z$\u20ac]{0,4})?$/.test(s)) return null
  let n = s.replace(/[^\d.,+-]/g, '')
  const lastComma = n.lastIndexOf(',')
  const lastDot = n.lastIndexOf('.')
  if (lastComma > -1 && lastDot > -1) {
    n = lastComma > lastDot ? n.replace(/\./g, '').replace(',', '.') : n.replace(/,/g, '')
  } else if (lastComma > -1) {
    n = /^[+-]?\d{1,3}(,\d{3})+$/.test(n) ? n.replace(/,/g, '') : n.replace(',', '.')
  }
  const v = Number(n)
  return Number.isFinite(v) ? v : null
}

const csvCell = (v) => {
  const s = v == null ? '' : String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
export const toCsv = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\n')

export const csvHref = (rows) => `data:text/csv;charset=utf-8,${encodeURIComponent(`\uFEFF${toCsv(rows)}`)}`

export const slugify = (s) => String(s || 'data').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'data'
