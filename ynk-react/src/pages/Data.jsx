import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { useLanguage } from '../i18n/LanguageContext'
import { INTELLIGENCE, INTELLIGENCE_DATASETS, INTELLIGENCE_MODELS, formatDate } from '../content/latest'
import { ArrowLeft, ArrowRight } from '../components/Icons'
import DataTable from '../components/viz/DataTable'
import DownloadGate from '../components/viz/DownloadGate'
import { parseCsv } from '../components/data/csv'
import dataCopy, { KIND_CLAIM } from '../components/data/copy'
import '../components/viz/viz.css'
import '../components/data/data.css'

const pick = (o, language) => (o && (o[language] || o.en)) || ''
const safeHttps = (url) => {
  try { return new URL(url).protocol === 'https:' ? url : null } catch { return null }
}
const DATASETS = Object.values(INTELLIGENCE_DATASETS).sort((a, b) => String(b.date).localeCompare(String(a.date)))
const KINDS = ['observed', 'estimate', 'model-parameter', 'hypothetical'].filter((k) => DATASETS.some((d) => d.kind === k))
const SOURCES = [...new Set(DATASETS.map((d) => d.source.name))].sort((a, b) => a.localeCompare(b))
const SITE = 'https://ynk-techusa.com'

// Articles and Scenario Lab models that use a dataset.
function usesOf(d) {
  const articles = INTELLIGENCE.filter((a) => d.publications.includes(a.slug) || (a.datasets || []).includes(d.dataset_id))
  const models = Object.values(INTELLIGENCE_MODELS).filter((m) =>
    m.links.datasets.includes(d.dataset_id) || m.inputs.some((i) => i.dataset_id === d.dataset_id))
  return { articles, models }
}

// A dataset.date may be YYYY, YYYY-MM or YYYY-MM-DD.
function formatPeriod(date, language) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return formatDate(date, language)
  if (/^\d{4}-\d{2}$/.test(date)) return new Intl.DateTimeFormat(language, { month: 'short', year: 'numeric' }).format(new Date(`${date}-15T12:00:00`))
  return date
}

function Background() {
  return (
    <div className="hub-bg" aria-hidden="true">
      <div className="hub-glow hub-glow-a" />
      <div className="hub-grid" />
    </div>
  )
}

function KindBadge({ kind, c }) {
  return <span className={`viz-claim viz-claim--${KIND_CLAIM[kind] || 'context'}`} title={c.kindHelp[kind]}>{c.kinds[kind] || kind}</span>
}

function Downloads({ dataset, language }) {
  return (
    <DownloadGate language={language}>
      {dataset.files.map((f) => (
        <a key={f.path} className="viz-btn" href={f.path} download>{f.format.toUpperCase()}</a>
      ))}
    </DownloadGate>
  )
}

const fetchRows = async (dataset) => {
  const json = dataset.files.find((f) => f.format === 'json')
  const file = json || dataset.files[0]
  const res = await fetch(file.path)
  if (!res.ok) throw new Error(String(res.status))
  if (json) {
    const data = await res.json()
    return data.map((r) => dataset.columns.map((col) => (r[col.name] == null ? '' : String(r[col.name]))))
  }
  return parseCsv(await res.text()).slice(1)
}

function Preview({ dataset, c, language }) {
  const [state, setState] = useState({ key: null, rows: null, error: false })
  const [attempt, setAttempt] = useState(0)
  const key = `${dataset.dataset_id}:${attempt}`

  useEffect(() => {
    let active = true
    fetchRows(dataset)
      .then((rows) => active && setState({ key, rows, error: false }))
      .catch(() => active && setState({ key, rows: null, error: true }))
    return () => { active = false }
  }, [dataset, key])

  const header = dataset.columns.map((col) => (col.unit ? `${col.name} (${col.unit})` : col.name))
  if (state.key !== key) return <p className="dl-status" role="status">{c.loading}</p>
  if (state.error) {
    return (
      <div className="dl-status" role="alert">
        <p>{c.loadFailed}</p>
        <button type="button" className="viz-btn" onClick={() => setAttempt((n) => n + 1)}>{c.retry}</button>
      </div>
    )
  }
  return <DataTable rows={[header, ...state.rows]} caption={pick(dataset.title, language)} language={language} />
}

function Citation({ dataset, c, language }) {
  const [copyState, setCopyState] = useState('')
  const text = `${dataset.source.name}. ${pick(dataset.title, language)}. ${c.library}, ${c.version.toLowerCase()} ${dataset.version}, ${dataset.date}. ${SITE}/data/${dataset.dataset_id}`
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopyState('copied') } catch { setCopyState('failed') }
  }
  return (
    <section className="dl-panel" aria-labelledby="dl-cite-h">
      <h2 id="dl-cite-h">{c.cite}</h2>
      <p className="dl-cite">{text}</p>
      <span className="viz-actions">
        <button type="button" className="viz-btn" onClick={copy}>{c.copy}</button>
        <span className="viz-muted" aria-live="polite">{copyState === 'copied' ? c.copied : copyState === 'failed' ? c.copyFailed : ''}</span>
      </span>
    </section>
  )
}

function DatasetPage({ dataset, language, c }) {
  const { articles, models } = useMemo(() => usesOf(dataset), [dataset])
  const source = safeHttps(dataset.source.url)
  const license = safeHttps(dataset.license.url)
  return (
    <div className="hub dl-page">
      <Background />
      <div className="container dl-wrap">
        <Link to="/data" className="hub-link ar-back"><ArrowLeft /> {c.back}</Link>
        <div className="dl-kicker">
          <span className="section-tag">{c.tag}</span>
          <KindBadge kind={dataset.kind} c={c} />
        </div>
        <h1 className="ar-title">{pick(dataset.title, language)}</h1>
        <p className="dl-sub">{pick(dataset.description, language)}</p>

        <dl className="dl-meta">
          <div><dt>{c.source}</dt><dd>{source ? <a href={source} target="_blank" rel="noopener noreferrer nofollow">{dataset.source.name}</a> : dataset.source.name}</dd></div>
          <div><dt>{c.date}</dt><dd>{formatPeriod(dataset.date, language)}</dd></div>
          {dataset.retrieved && <div><dt>{c.retrieved}</dt><dd>{formatDate(dataset.retrieved, language)}</dd></div>}
          <div><dt>{c.version}</dt><dd>{dataset.version}</dd></div>
          <div><dt>{c.license}</dt><dd>{license ? <a href={license} target="_blank" rel="noopener noreferrer nofollow">{dataset.license.name}</a> : dataset.license.name}</dd></div>
          <div><dt>{c.downloads}</dt><dd className="viz-actions"><Downloads dataset={dataset} language={language} /></dd></div>
        </dl>

        <section className="dl-panel" aria-labelledby="dl-data-h">
          <h2 id="dl-data-h">{c.preview} <span className="viz-muted">{dataset.rows} {c.rows}</span></h2>
          <Preview dataset={dataset} c={c} language={language} />
        </section>

        <div className="dl-two">
          <section className="dl-panel" aria-labelledby="dl-cols-h">
            <h2 id="dl-cols-h">{c.columns}</h2>
            <DataTable compact sortable={false} language={language}
              rows={[[c.column, c.type, c.unit, c.description], ...dataset.columns.map((col) => [col.name, c.types[col.type] || col.type, col.unit || '', col.description || ''])]} />
          </section>
          <section className="dl-panel" aria-labelledby="dl-method-h">
            <h2 id="dl-method-h">{c.methodology}</h2>
            <p className="dl-method">{pick(dataset.methodology, language)}</p>
          </section>
        </div>

        {(articles.length > 0 || models.length > 0) && (
          <section className="dl-uses" aria-labelledby="dl-uses-h">
            <h2 id="dl-uses-h">{c.usedIn}</h2>
            {articles.map((a) => (
              <Link key={a.slug} to={`/latest/${a.slug}`} className="dl-use">
                <span className={`lt-type lt-type--${a.type}`}>{c.article}</span>
                <strong>{pick(a.title, language)}</strong>
                <span className="viz-muted">{pick(a.summary, language)}</span>
              </Link>
            ))}
            {models.map((m) => (
              <Link key={m.model_id} to={`/lab/${m.model_id}`} className="dl-use">
                <span className="viz-claim viz-claim--scenario">{c.model}</span>
                <strong>{pick(m.title, language)}</strong>
                <span className="hub-link">{c.openModel} <ArrowRight /></span>
              </Link>
            ))}
          </section>
        )}

        <Citation dataset={dataset} c={c} language={language} />
      </div>
    </div>
  )
}

function Index({ language, c }) {
  const [params, setParams] = useSearchParams()
  const query = params.get('q') || ''
  const kind = KINDS.includes(params.get('kind')) ? params.get('kind') : 'all'
  const source = SOURCES.includes(params.get('source')) ? params.get('source') : ''
  const update = (key, value) => {
    const next = new URLSearchParams(params)
    if (value && value !== 'all') next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true, preventScrollReset: true })
  }

  const items = useMemo(() => {
    const q = query.trim().toLowerCase()
    return DATASETS.filter((d) => {
      if (kind !== 'all' && d.kind !== kind) return false
      if (source && d.source.name !== source) return false
      if (!q) return true
      const hay = [pick(d.title, language), pick(d.description, language), d.title.en, d.source.name, d.dataset_id, ...d.columns.map((col) => col.name)].join(' ').toLowerCase()
      return hay.includes(q)
    })
  }, [query, kind, source, language])

  return (
    <div className="hub dl-page">
      <Background />
      <section className="lt-hero">
        <div className="container">
          <span className="section-tag">{c.tag}</span>
          <h1 className="hub-title">{c.title1} <span className="text-gradient">{c.title2}</span></h1>
          <p className="hub-sub">{c.sub}</p>
          <div className="lt-toolbar dl-toolbar">
            <div className="lt-filters" role="group" aria-label={c.tag}>
              {['all', ...KINDS].map((k) => (
                <button key={k} type="button" className={`lt-filter${kind === k ? ' active' : ''}`} aria-pressed={kind === k}
                  title={k === 'all' ? undefined : c.kindHelp[k]} onClick={() => update('kind', k)}>
                  {k === 'all' ? c.allKinds : c.kinds[k]}
                </button>
              ))}
            </div>
            <div className="dl-search">
              <select value={source} onChange={(e) => update('source', e.target.value)} aria-label={c.source}>
                <option value="">{c.allSources}</option>
                {SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <input type="search" value={query} placeholder={c.search} aria-label={c.search} onChange={(e) => update('q', e.target.value)} />
            </div>
          </div>
        </div>
      </section>

      <div className="container dl-index">
        <p className="viz-muted dl-count" aria-live="polite">{c.count(items.length)}</p>
        {items.length === 0 && (
          <div className="dl-status">
            <p>{c.none}</p>
            <button type="button" className="viz-btn" onClick={() => setParams(new URLSearchParams(), { replace: true })}>{c.clear}</button>
          </div>
        )}
        <div className="dl-grid">
          {items.map((d) => {
            const { articles, models } = usesOf(d)
            return (
              <article key={d.dataset_id} className="dl-card">
                <div className="dl-card-head">
                  <KindBadge kind={d.kind} c={c} />
                  <span className="viz-muted">{formatPeriod(d.date, language)}</span>
                </div>
                <h2><Link to={`/data/${d.dataset_id}`} className="dl-card-link">{pick(d.title, language)}</Link></h2>
                <p>{pick(d.description, language)}</p>
                <p className="dl-card-meta">
                  {c.source}: {d.source.name} · {d.rows} {c.rows} · {c.version} {d.version}
                  {(articles.length + models.length) > 0 && <> · {c.usedIn} {articles.length + models.length}</>}
                </p>
                <span className="viz-actions">
                  <Downloads dataset={d} language={language} />
                  <span className="hub-link" aria-hidden="true">{c.open} <ArrowRight /></span>
                </span>
              </article>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export default function Data() {
  const { id } = useParams()
  const { language } = useLanguage()
  const c = dataCopy(language)
  if (id) {
    const dataset = INTELLIGENCE_DATASETS[id]
    return dataset ? <DatasetPage key={id} dataset={dataset} language={language} c={c} /> : <Navigate to="/data" replace />
  }
  return <Index language={language} c={c} />
}
