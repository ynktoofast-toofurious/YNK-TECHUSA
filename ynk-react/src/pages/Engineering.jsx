import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLanguage } from '../i18n/LanguageContext'
import { INTELLIGENCE_RELEASES, formatDate } from '../content/latest'
import { ArrowRight } from '../components/Icons'
import engineeringCopy, { STATUS_ORDER } from '../components/engineering/copy'
import '../components/viz/viz.css'
import '../components/engineering/engineering.css'

const REPO = 'https://github.com/ynktoofast-toofurious/YNK-TECHUSA'
const RUN_RE = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+$/
const pick = (o, language) => (o && (o[language] || o.en)) || ''

function weekRange(start, end, language) {
  const a = new Date(`${start}T12:00:00`)
  const b = new Date(`${end}T12:00:00`)
  const fmt = new Intl.DateTimeFormat(language, { month: 'short', day: 'numeric', year: 'numeric' })
  return typeof fmt.formatRange === 'function' ? fmt.formatRange(a, b) : `${fmt.format(a)} - ${fmt.format(b)}`
}

function LiveState({ item, c, language }) {
  const { live } = item
  if (live) {
    const run = live.method === 'pages' && RUN_RE.test(live.run_url || '') ? live.run_url : null
    return (
      <span className="en-state en-state--live">
        <span className="en-dot" aria-hidden="true" />
        <strong>{c.live}</strong>
        <span>
          {live.method === 'owner' ? c.confirmed : c.verified} {formatDate(live.verified_at, language)}
        </span>
        {run && <a href={run} target="_blank" rel="noopener noreferrer nofollow">{c.deployRun}</a>}
      </span>
    )
  }
  if (item.status === 'shipped' || item.status === 'fix') {
    return <span className="en-state en-state--pending">{item.target === 'apps-script' ? c.pendingScript : c.pendingSite}</span>
  }
  if (item.status === 'in-progress' && item.prs.length) return <span className="en-state">{c.inReview}</span>
  return null
}

function Item({ item, c, language }) {
  return (
    <li className={`en-item en-item--${item.status}`}>
      <div className="en-item-head">
        <span className={`en-status en-status--${item.status}`}>{c.statusOne[item.status]}</span>
        <h3>{pick(item.title, language)}</h3>
      </div>
      {item.detail && <p>{pick(item.detail, language)}</p>}
      {item.blocked_by && <p className="en-blocked"><strong>{c.blockedBy}:</strong> {pick(item.blocked_by, language)}</p>}
      <div className="en-item-foot">
        <LiveState item={item} c={c} language={language} />
        {item.prs.map((n) => (
          <a key={n} className="en-pr" href={`${REPO}/pull/${n}`} target="_blank" rel="noopener noreferrer nofollow" aria-label={`${c.pr} ${n}`}>#{n}</a>
        ))}
        {item.href && item.live && (
          item.href.startsWith('/')
            ? <Link className="hub-link" to={item.href}>{c.open} <ArrowRight /></Link>
            : <a className="hub-link" href={item.href}>{c.open} <ArrowRight /></a>
        )}
      </div>
    </li>
  )
}

export default function Engineering() {
  const { language } = useLanguage()
  const c = engineeringCopy(language)
  const [params, setParams] = useSearchParams()
  const release = INTELLIGENCE_RELEASES.find((r) => r.week === params.get('week')) || INTELLIGENCE_RELEASES[0]
  const filter = STATUS_ORDER.includes(params.get('status')) ? params.get('status') : 'all'
  const set = (key, value) => {
    const next = new URLSearchParams(params)
    if (value && value !== 'all') next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true, preventScrollReset: true })
  }

  const groups = useMemo(() => (release
    ? STATUS_ORDER.map((status) => ({ status, items: release.items.filter((it) => it.status === status) })).filter((g) => g.items.length)
    : []), [release])
  const shown = filter === 'all' ? groups : groups.filter((g) => g.status === filter)

  return (
    <div className="hub en-page">
      <div className="hub-bg" aria-hidden="true">
        <div className="hub-glow hub-glow-a" />
        <div className="hub-grid" />
      </div>
      <section className="lt-hero">
        <div className="container">
          <span className="section-tag">{c.tag}</span>
          <h1 className="hub-title">{c.title1} <span className="text-gradient">{c.title2}</span></h1>
          <p className="hub-sub">{c.sub}</p>
        </div>
      </section>

      <div className="container en-wrap">
        {!release && <p className="en-empty">{c.empty}</p>}
        {release && (
          <>
            <div className="lt-toolbar en-toolbar">
              <div className="lt-filters" role="group" aria-label={c.tag}>
                <button type="button" className={`lt-filter${filter === 'all' ? ' active' : ''}`} aria-pressed={filter === 'all'} onClick={() => set('status', 'all')}>
                  {c.all} <span className="lt-count">{release.items.length}</span>
                </button>
                {groups.map((g) => (
                  <button key={g.status} type="button" className={`lt-filter${filter === g.status ? ' active' : ''}`} aria-pressed={filter === g.status}
                    onClick={() => set('status', g.status)}>
                    {c.statuses[g.status]} <span className="lt-count">{g.items.length}</span>
                  </button>
                ))}
              </div>
              {INTELLIGENCE_RELEASES.length > 1 && (
                <select className="en-week-select" value={release.week} aria-label={c.week}
                  onChange={(e) => set('week', e.target.value === INTELLIGENCE_RELEASES[0].week ? '' : e.target.value)}>
                  {INTELLIGENCE_RELEASES.map((r) => (
                    <option key={r.week} value={r.week}>{c.weekLabel(Number(r.week.slice(6)))}, {weekRange(r.start, r.end, language)}</option>
                  ))}
                </select>
              )}
            </div>

            <header className="en-week">
              <p className="en-week-label">
                {c.weekLabel(Number(release.week.slice(6)))} · <time dateTime={release.start}>{weekRange(release.start, release.end, language)}</time>
              </p>
              <h2>{pick(release.title, language)}</h2>
              <p>{pick(release.summary, language)}</p>
            </header>

            {shown.map((g) => (
              <section key={g.status} className="en-group" aria-labelledby={`en-${g.status}`}>
                <h2 id={`en-${g.status}`}>{c.statuses[g.status]} <span className="viz-muted">{g.items.length}</span></h2>
                <ul className="en-list">
                  {g.items.map((it) => <Item key={it.id} item={it} c={c} language={language} />)}
                </ul>
              </section>
            ))}

            <details className="en-how">
              <summary>{c.howTitle}</summary>
              <ul>{c.how.map((t) => <li key={t}>{t}</li>)}</ul>
            </details>
          </>
        )}
      </div>
    </div>
  )
}
