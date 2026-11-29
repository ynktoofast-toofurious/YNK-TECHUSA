import { useMemo, useState } from 'react'
import vizCopy from './copy'
import DownloadGate from './DownloadGate'
import { csvHref, parseCellNumber, slugify } from './scale'

// Sortable, filterable table. rows: string[][]; with head, rows[0] is the header row.
export default function DataTable({ rows, head = true, caption, language = 'en', sortable = true, download = false, compact = false }) {
  const c = vizCopy(language)
  const [header, body] = head ? [rows[0], rows.slice(1)] : [null, rows]
  const [sort, setSort] = useState({ col: -1, dir: 1 })
  const [query, setQuery] = useState('')
  const canSort = sortable && header && body.length > 1
  const canFilter = body.length > 8

  // A column sorts as numbers when every non-empty cell reads as one.
  const numeric = useMemo(() => (header || body[0] || []).map((_, i) => {
    const cells = body.map((r) => r[i]).filter((v) => v != null && String(v).trim() !== '')
    return cells.length > 0 && cells.every((v) => parseCellNumber(v) != null)
  }), [header, body])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    let out = q ? body.filter((r) => r.some((cell) => String(cell).toLowerCase().includes(q))) : body.slice()
    if (sort.col >= 0) {
      const i = sort.col
      out = out.slice().sort((a, b) => {
        const d = numeric[i]
          ? (parseCellNumber(a[i]) ?? -Infinity) - (parseCellNumber(b[i]) ?? -Infinity)
          : String(a[i] ?? '').localeCompare(String(b[i] ?? ''), language, { numeric: true })
        return d * sort.dir
      })
    }
    return out
  }, [body, query, sort, numeric, language])

  const toggle = (i) => setSort((s) => (s.col === i ? (s.dir === 1 ? { col: i, dir: -1 } : { col: -1, dir: 1 }) : { col: i, dir: 1 }))

  return (
    <div className={`viz-table${compact ? ' viz-table--compact' : ''}`}>
      {(canFilter || download) && (
        <div className="viz-table-tools">
          {canFilter && (
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={c.filter} aria-label={c.filter} />
          )}
          {canFilter && <span className="viz-muted">{shown.length} / {body.length} {c.rows}</span>}
          {download && (
            <DownloadGate language={language}>
              <a className="viz-btn" href={csvHref(rows)} download={`${slugify(caption)}.csv`}>{c.downloadCsv}</a>
            </DownloadGate>
          )}
        </div>
      )}
      <div className="viz-table-scroll" tabIndex={0} role="region" aria-label={caption || c.viewData}>
        <table>
          {caption && <caption>{caption}</caption>}
          {header && (
            <thead>
              <tr>
                {header.map((h, i) => {
                  const active = sort.col === i
                  return (
                    <th key={i} scope="col" aria-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
                      className={numeric[i] ? 'num' : undefined}>
                      {canSort ? (
                        <button type="button" onClick={() => toggle(i)}>
                          {h || '\u00a0'}
                          <span className={`viz-sort${active ? ' on' : ''}`} aria-hidden="true">{active ? (sort.dir === 1 ? '\u25b2' : '\u25bc') : '\u2195'}</span>
                        </button>
                      ) : h}
                    </th>
                  )
                })}
              </tr>
            </thead>
          )}
          <tbody>
            {shown.map((r, ri) => (
              <tr key={ri}>{r.map((cell, i) => (i === 0 && header ? <th key={i} scope="row">{cell}</th> : <td key={i} className={numeric[i] ? 'num' : undefined}>{cell}</td>))}</tr>
            ))}
            {!shown.length && <tr><td colSpan={(header || [1]).length} className="viz-muted">{c.noRows}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}
