import { Link } from 'react-router-dom'
import { useLanguage } from '../i18n/LanguageContext'
import { ArrowRight } from './Icons'

const pick = (o, language) => (o ? o[language] || o.en : '')

const LOCK = (
  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0110 0v4" />
  </svg>
)

export function SolutionStatus({ status }) {
  const { t } = useLanguage()
  const s = t('solutionsUi')
  return (
    <span className="sol-meta">
      <span className={`sol-status sol-status--${status}`} title={s.statusNote[status]}>{s.statuses[status]}</span>
      <span className="sol-lock">{LOCK}{s.restricted}</span>
    </span>
  )
}

// Public preview only: name, problem, objective and status. Never anything proprietary.
export default function SolutionCard({ solution, compact = false }) {
  const { t, language } = useLanguage()
  const s = t('solutionsUi')
  return (
    <Link to={`/solutions/${solution.solution_id}`} className={`sol-card${compact ? ' sol-card--compact' : ''}`}>
      <SolutionStatus status={solution.status} />
      <h3 className="sol-title">{pick(solution.title, language)}</h3>
      <p className="sol-text">{pick(compact ? solution.objective : solution.problem, language)}</p>
      <span className="sol-open">{s.view} <ArrowRight /></span>
    </Link>
  )
}
