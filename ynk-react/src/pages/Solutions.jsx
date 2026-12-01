import { Link, Navigate, useParams } from 'react-router-dom'
import { useLanguage } from '../i18n/LanguageContext'
import { INTELLIGENCE, INTELLIGENCE_SOLUTIONS, formatDate } from '../content/latest'
import SolutionCard, { SolutionStatus } from '../components/SolutionCard'
import RequestAccess from '../components/RequestAccess'
import { ArrowLeft, ArrowRight } from '../components/Icons'
import '../components/solutions.css'

const pick = (o, language) => (o ? o[language] || o.en : '')

function SolutionList() {
  const { t } = useLanguage()
  const s = t('solutionsUi')
  return (
    <>
      <ol className="sol-how">
        {s.how.map((step, i) => <li key={step}><span>{i + 1}</span>{step}</li>)}
      </ol>
      {INTELLIGENCE_SOLUTIONS.length
        ? <div className="sol-grid">{INTELLIGENCE_SOLUTIONS.map((sol) => <SolutionCard key={sol.solution_id} solution={sol} />)}</div>
        : <p className="lt-empty">{s.empty}</p>}
    </>
  )
}

function SolutionDetail({ solution }) {
  const { t, language } = useLanguage()
  const s = t('solutionsUi')
  const title = pick(solution.title, language)
  const related = solution.related_articles.map((slug) => INTELLIGENCE.find((a) => a.slug === slug)).filter(Boolean)
  return (
    <article className="sol-detail">
      <Link to="/solutions" className="hub-link ar-back"><ArrowLeft /> {s.back}</Link>
      <SolutionStatus status={solution.status} />
      <h1 className="ar-title">{title}</h1>
      <p className="sol-note">{s.statusNote[solution.status]}</p>

      <dl className="sol-facts">
        <div><dt>{s.problem}</dt><dd>{pick(solution.problem, language)}</dd></div>
        <div><dt>{s.objective}</dt><dd>{pick(solution.objective, language)}</dd></div>
        <div><dt>{s.audience}</dt><dd>{pick(solution.audience, language)}</dd></div>
      </dl>

      {related.length > 0 && (
        <section className="sol-related">
          <h2>{s.related}</h2>
          <ul>
            {related.map((a) => (
              <li key={a.slug}>
                <Link to={`/latest/${a.slug}`} className="hub-link">{a.title[language] || a.title.en} <ArrowRight /></Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="ar-gate sol-request" aria-labelledby="sol-request-title">
        <span className="section-tag">{s.restricted}</span>
        <h2 id="sol-request-title">{s.requestTitle}</h2>
        <p>{s.requestText}</p>
        <RequestAccess item={{ type: 'solution', id: solution.solution_id, title, path: `/solutions/${solution.solution_id}` }} />
        <small>{s.notIncluded}</small>
      </section>

      <p className="sol-version">{s.version.replace('{v}', solution.version).replace('{date}', formatDate(solution.updated, language))}</p>
    </article>
  )
}

export default function Solutions() {
  const { id } = useParams()
  const { t } = useLanguage()
  const s = t('solutionsUi')
  const solution = id ? INTELLIGENCE_SOLUTIONS.find((x) => x.solution_id === id) : null
  if (id && !solution) return <Navigate to="/solutions" replace />

  return (
    <div className="hub lt-page sol-page">
      <div className="hub-bg" aria-hidden="true">
        <div className="hub-glow hub-glow-a" />
        <div className="hub-grid" />
      </div>
      <section className="lt-hero">
        <div className="container">
          {solution ? <SolutionDetail solution={solution} /> : (
            <>
              <span className="section-tag">{s.tag}</span>
              <h1 className="hub-title">{s.title1} <span className="text-gradient">{s.title2}</span></h1>
              <p className="hub-sub">{s.sub}</p>
              <SolutionList />
            </>
          )}
        </div>
      </section>
    </div>
  )
}
