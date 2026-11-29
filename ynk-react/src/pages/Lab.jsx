import { Link, Navigate, useParams } from 'react-router-dom'
import { useLanguage } from '../i18n/LanguageContext'
import { INTELLIGENCE, INTELLIGENCE_DATASETS, INTELLIGENCE_MODELS, formatDate } from '../content/latest'
import { ArrowLeft, ArrowRight } from '../components/Icons'
import ScenarioLab from '../components/lab/ScenarioLab'
import labCopy from '../components/lab/copy'
import '../components/viz/viz.css'
import '../components/lab/lab.css'

const pick = (o, language) => (o && (o[language] || o.en)) || ''
const MODELS = Object.values(INTELLIGENCE_MODELS).sort((a, b) => b.date.localeCompare(a.date))

function Background() {
  return (
    <div className="hub-bg" aria-hidden="true">
      <div className="hub-glow hub-glow-a" />
      <div className="hub-grid" />
    </div>
  )
}

function ModelPage({ model, language, c }) {
  return (
    <div className="hub lab-page">
      <Background />
      <div className="container lab-wrap">
        <Link to="/lab" className="hub-link ar-back"><ArrowLeft /> {c.back}</Link>
        <span className="section-tag">{c.tag}</span>
        <h1 className="ar-title">{pick(model.title, language)}</h1>
        <p className="lab-sub">{pick(model.summary, language)}</p>
        <p className="lab-meta">
          {c.version} {model.version} · {c.updated} <time dateTime={model.date}>{formatDate(model.date, language)}</time>
        </p>
        <ScenarioLab key={model.model_id} model={model} language={language} articles={INTELLIGENCE} datasets={INTELLIGENCE_DATASETS} />
      </div>
    </div>
  )
}

export default function Lab() {
  const { modelId } = useParams()
  const { language } = useLanguage()
  const c = labCopy(language)

  if (modelId) {
    const model = INTELLIGENCE_MODELS[modelId]
    return model ? <ModelPage model={model} language={language} c={c} /> : <Navigate to="/lab" replace />
  }

  return (
    <div className="hub lab-page">
      <Background />
      <section className="lt-hero">
        <div className="container">
          <span className="section-tag">{c.tag}</span>
          <h1 className="hub-title">{c.title1} <span className="text-gradient">{c.title2}</span></h1>
          <p className="hub-sub">{c.sub}</p>
        </div>
      </section>
      <div className="container lab-index">
        {MODELS.length === 0 && <p className="lab-sub">{c.empty}</p>}
        {MODELS.map((m) => (
          <Link key={m.model_id} to={`/lab/${m.model_id}`} className="lab-card">
            <span className="viz-claim viz-claim--scenario">{c.output}</span>
            <h2>{pick(m.title, language)}</h2>
            <p>{pick(m.summary, language)}</p>
            <span className="lab-card-meta">{m.inputs.length} {c.inputsCount} · {formatDate(m.date, language)}</span>
            <span className="hub-link">{c.open} <ArrowRight /></span>
          </Link>
        ))}
      </div>
    </div>
  )
}
