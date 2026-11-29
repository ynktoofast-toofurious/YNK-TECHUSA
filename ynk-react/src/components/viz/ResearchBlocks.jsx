import { Link } from 'react-router-dom'
import vizCopy from './copy'
import DownloadGate from './DownloadGate'

const safeHttps = (url) => {
  try { return new URL(url).protocol === 'https:' ? url : null } catch { return null }
}

// Labels what a statement is (fact, estimate, forecast, scenario, target) so readers never confuse them.
export function Callout({ block, language, children }) {
  const c = vizCopy(language)
  return (
    <aside className={`viz-callout viz-callout--${block.claim}`}>
      <span className={`viz-claim viz-claim--${block.claim}`}>{c.claims[block.claim] || block.claim}</span>
      <p>{children || block.text}</p>
      {block.basis && <p className="viz-muted">{c.basis}: {block.basis}</p>}
    </aside>
  )
}

export function Methodology({ block, language, children }) {
  const c = vizCopy(language)
  return (
    <details className="viz-method" open>
      <summary>{block.title || c.methodology}</summary>
      {block.text && <p>{children || block.text}</p>}
      {block.items && <ul>{block.items.map((it, i) => <li key={i}>{it}</li>)}</ul>}
    </details>
  )
}

const pick = (o, language) => (o && (o[language] || o.en)) || ''

// Compact card for a Data Library dataset: provenance, version, license and downloads.
export function DatasetCard({ dataset, language }) {
  const c = vizCopy(language)
  if (!dataset) return null
  const source = safeHttps(dataset.source?.url)
  const license = safeHttps(dataset.license?.url)
  return (
    <section className="viz-dataset" aria-label={`${c.dataset}: ${pick(dataset.title, language)}`}>
      <div className="viz-head">
        <span className={`viz-claim viz-claim--${dataset.kind === 'observed' ? 'observed' : 'estimate'}`}>{c.dataset}</span>
        <strong className="viz-title">{pick(dataset.title, language)}</strong>
      </div>
      <p className="viz-muted">{pick(dataset.description, language)}</p>
      <dl>
        <div><dt>{c.source}</dt><dd>{source ? <a href={source} target="_blank" rel="noopener noreferrer nofollow">{dataset.source.name}</a> : dataset.source?.name}</dd></div>
        <div><dt>{c.date}</dt><dd>{dataset.date}</dd></div>
        <div><dt>{c.version}</dt><dd>{dataset.version}</dd></div>
        <div><dt>{c.license}</dt><dd>{license ? <a href={license} target="_blank" rel="noopener noreferrer nofollow">{dataset.license.name}</a> : dataset.license?.name}</dd></div>
      </dl>
      <details className="viz-method">
        <summary>{c.methodology}</summary>
        <p>{pick(dataset.methodology, language)}</p>
      </details>
      <span className="viz-actions">
        <DownloadGate language={language}>
          {dataset.files.map((f) => (
            <a key={f.path} className="viz-btn" href={f.path} download>{f.format === 'csv' ? c.downloadCsv : c.downloadJson}</a>
          ))}
        </DownloadGate>
        <Link className="viz-btn" to={`/data/${dataset.dataset_id}`}>{c.openLibrary}</Link>
        {dataset.rows != null && <span className="viz-muted">{dataset.rows} {c.rows}</span>}
      </span>
    </section>
  )
}
