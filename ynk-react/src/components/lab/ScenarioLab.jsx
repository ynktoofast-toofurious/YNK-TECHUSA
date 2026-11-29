import { useEffect, useId, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Chart from '../viz/Chart'
import { DatasetCard } from '../viz/ResearchBlocks'
import { compileOutputs, formulaParts, parseFormula, runModel } from './expr'
import labCopy from './copy'

const pick = (o, language) => (o && (o[language] || o.en)) || ''
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const snap = (v, inp) => Number((Math.round((v - inp.min) / inp.step) * inp.step + inp.min).toPrecision(12))
const same = (a, b) => Math.abs(a - b) < 1e-9

// Formats a model value for people, in the reader's language.
function formatValue(value, spec, language, currency, { compact = false } = {}) {
  if (value == null || !Number.isFinite(value)) return '-'
  const abs = Math.abs(value)
  const digits = spec.digits ?? (spec.format === 'integer' ? 0 : abs >= 100 ? 0 : 2)
  const base = compact && abs >= 10000 ? { notation: 'compact', maximumFractionDigits: 1 } : { minimumFractionDigits: spec.format === 'currency' ? digits : 0, maximumFractionDigits: digits }
  let text
  if (spec.format === 'currency') text = new Intl.NumberFormat(language, { style: 'currency', currency, ...base }).format(value)
  else if (spec.format === 'percent') text = new Intl.NumberFormat(language, { style: 'percent', ...base, maximumFractionDigits: digits }).format(value / 100)
  else text = new Intl.NumberFormat(language, base).format(value)
  const unit = spec.format !== 'currency' && spec.format !== 'percent' ? pick(spec.unit, language) : ''
  return unit && !compact ? `${text} ${unit}` : text
}

const formatChange = (value, base, language) => {
  if (value == null || base == null || base === 0) return null
  const change = value / base - 1
  if (Math.abs(change) < 0.0005) return 0
  return new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 1, signDisplay: 'always' }).format(change)
}

// Reads a scenario from the address bar (?treated_members=300), keeping only valid, in-range inputs.
function valuesFromParams(params, inputs, defaults) {
  const values = { ...defaults }
  inputs.forEach((inp) => {
    const raw = params.get(inp.id)
    const n = raw == null || raw === '' ? NaN : Number(raw)
    if (Number.isFinite(n)) values[inp.id] = clamp(n, inp.min, inp.max)
  })
  return values
}

function SourceBadge({ type, c }) {
  return <span className={`lab-badge lab-badge--${type}`} title={c.sourceHelp[type]}>{c.sourceTypes[type]}</span>
}

function InputRow({ inp, value, baseline, customized, onChange, language, currency, c }) {
  const id = useId()
  const [draft, setDraft] = useState(null)
  const label = pick(inp.label, language)
  const changed = !same(value, baseline)
  const type = customized && changed ? 'user' : inp.source_type
  const commit = (raw, final) => {
    const n = Number(raw)
    if (raw === '' || !Number.isFinite(n)) return
    if (n >= inp.min && n <= inp.max) onChange(n)
    else if (final) onChange(clamp(n, inp.min, inp.max))
  }
  return (
    <div className={`lab-input${changed ? ' is-changed' : ''}`}>
      <div className="lab-input-head">
        <label htmlFor={`${id}-n`}>{label}</label>
        <SourceBadge type={type} c={c} />
      </div>
      {inp.help && <p className="lab-help" id={`${id}-h`}>{pick(inp.help, language)}</p>}
      <div className="lab-input-controls">
        <input
          type="range"
          min={inp.min}
          max={inp.max}
          step={inp.step}
          value={value}
          aria-label={label}
          aria-valuetext={formatValue(value, inp, language, currency)}
          onChange={(e) => { setDraft(null); onChange(Number(e.target.value)) }}
        />
        <input
          id={`${id}-n`}
          type="number"
          inputMode="decimal"
          min={inp.min}
          max={inp.max}
          step={inp.step}
          value={draft ?? String(value)}
          aria-describedby={inp.help ? `${id}-h` : undefined}
          onChange={(e) => { setDraft(e.target.value); commit(e.target.value, false) }}
          onBlur={(e) => { commit(e.target.value, true); setDraft(null) }}
          onKeyDown={(e) => { if (e.key === 'Enter') { commit(e.currentTarget.value, true); setDraft(null) } }}
        />
      </div>
      <p className="lab-input-foot">
        <strong>{formatValue(value, inp, language, currency)}</strong>
        {changed && <span>{c.baselineWas}: {formatValue(baseline, inp, language, currency)}</span>}
      </p>
    </div>
  )
}

function Formula({ output, values, results, specs, language, currency }) {
  const parts = useMemo(() => formulaParts(parseFormula(output.formula)), [output.formula])
  const show = (p, numeric) => {
    if (p.text != null) return p.text
    const spec = specs[p.ref]
    const v = p.ref in values ? values[p.ref] : results[p.ref]
    return numeric ? formatValue(v, { ...spec, unit: null }, language, currency) : pick(spec.label, language)
  }
  return (
    <div className="lab-formula">
      <p>
        <strong>{pick(output.label, language)}</strong> =
        {' '}{parts.map((p, i) => (p.ref ? <span key={i} className="lab-ref">{show(p)}</span> : <span key={i}>{p.text}</span>))}
      </p>
      <p className="lab-formula-num">
        = {parts.map((p) => show(p, true)).join('')} = <strong>{formatValue(results[output.id], output, language, currency)}</strong>
      </p>
    </div>
  )
}

export default function ScenarioLab({ model, language, articles = [], datasets = {} }) {
  const c = labCopy(language)
  const { inputs, outputs, presets, currency } = model
  const [params, setParams] = useSearchParams()
  const compiled = useMemo(() => compileOutputs(outputs), [outputs])
  const defaults = useMemo(() => Object.fromEntries(inputs.map((i) => [i.id, i.default])), [inputs])
  const specs = useMemo(() => Object.fromEntries([...inputs, ...outputs].map((s) => [s.id, s])), [inputs, outputs])
  const [values, setValues] = useState(() => valuesFromParams(params, inputs, defaults))
  const [sweep, setSweep] = useState({ input: model.sensitivity?.input || inputs[0].id, output: model.sensitivity?.output || outputs[0].id })
  const [copyState, setCopyState] = useState('')

  const presetValues = (p) => ({ ...defaults, ...p.values })
  const active = presets.find((p) => inputs.every((i) => same(presetValues(p)[i.id], values[i.id])))
  const results = useMemo(() => runModel(compiled, values), [compiled, values])
  const baseResults = useMemo(() => runModel(compiled, defaults), [compiled, defaults])

  // Keep the address bar in step so a scenario can be shared. Only inputs that differ from the baseline are written.
  useEffect(() => {
    const next = new URLSearchParams()
    inputs.forEach((i) => { if (!same(values[i.id], i.default)) next.set(i.id, String(values[i.id])) })
    if (next.toString() !== params.toString()) setParams(next, { replace: true, preventScrollReset: true })
  }, [values, inputs, params, setParams])

  const setValue = (id, v) => { setCopyState(''); setValues((prev) => ({ ...prev, [id]: v })) }

  const sweepInput = specs[sweep.input]
  const sweepOutput = specs[sweep.output]
  const chart = useMemo(() => {
    const xs = [...new Set(Array.from({ length: 9 }, (_, k) => snap(sweepInput.min + ((sweepInput.max - sweepInput.min) * k) / 8, sweepInput)))]
      .filter((x) => x >= sweepInput.min && x <= sweepInput.max)
    const line = (base) => xs.map((x) => runModel(compiled, { ...base, [sweepInput.id]: x })[sweepOutput.id])
    const othersAtBaseline = inputs.every((i) => i.id === sweepInput.id || same(values[i.id], i.default))
    const series = [{ name: active && active.id !== 'baseline' ? pick(active.label, language) : (active ? c.baseline : c.custom), values: line(values) }]
    if (!othersAtBaseline) series.push({ name: c.baseline, values: line(defaults) })
    const unit = sweepOutput.format === 'currency' ? (currency === 'USD' ? '$' : currency) : sweepOutput.format === 'percent' ? '%' : ''
    return {
      kind: 'line',
      claim: 'scenario',
      title: `${pick(sweepOutput.label, language)}: ${pick(sweepInput.label, language)}`,
      labels: xs.map((x) => formatValue(x, sweepInput, language, currency, { compact: true })),
      series,
      x: { label: pick(sweepInput.label, language) },
      y: { label: pick(sweepOutput.label, language), unit },
      caption: `${c.current}: ${formatValue(values[sweepInput.id], sweepInput, language, currency)}. ${c.sensitivityCaption}`,
      source: { text: c.chartSource },
    }
  }, [sweepInput, sweepOutput, compiled, values, defaults, inputs, active, language, currency, c])

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
  }

  const linkedArticles = model.links.articles.map((slug) => articles.find((a) => a.slug === slug)).filter(Boolean)
  const linkedDatasets = model.links.datasets.map((id) => datasets[id]).filter(Boolean)

  return (
    <div className="lab">
      <p className="lab-disclaimer"><span className="viz-claim viz-claim--scenario">{c.output}</span> {c.disclaimer}</p>

      <div className="lab-presets" role="group" aria-label={c.scenarios}>
        {presets.map((p) => (
          <button key={p.id} type="button" className={`lab-preset${active?.id === p.id ? ' active' : ''}`} aria-pressed={active?.id === p.id}
            title={pick(p.description, language) || undefined} onClick={() => { setCopyState(''); setValues(presetValues(p)) }}>
            {pick(p.label, language)}
          </button>
        ))}
        {!active && <span className="lab-preset active lab-preset--custom" aria-current="true">{c.custom}</span>}
      </div>
      {active?.description && <p className="lab-preset-desc">{pick(active.description, language)}</p>}

      <div className="lab-grid">
        <section className="lab-panel lab-inputs" aria-labelledby="lab-inputs-h">
          <div className="lab-panel-head">
            <h2 id="lab-inputs-h">{c.assumptions}</h2>
            <button type="button" className="viz-btn" disabled={active?.id === 'baseline'} onClick={() => { setCopyState(''); setValues(defaults) }}>{c.reset}</button>
          </div>
          {inputs.map((inp) => (
            <InputRow key={inp.id} inp={inp} value={values[inp.id]} baseline={inp.default} customized={!active}
              onChange={(v) => setValue(inp.id, v)} language={language} currency={currency} c={c} />
          ))}
          <ul className="lab-legend">
            {['observed', 'estimated', 'user'].map((type) => (
              <li key={type}><SourceBadge type={type} c={c} /> {c.sourceHelp[type]}</li>
            ))}
          </ul>
        </section>

        <div className="lab-main">
          <section className="lab-panel" aria-labelledby="lab-results-h">
            <div className="lab-panel-head">
              <h2 id="lab-results-h">{c.results}</h2>
              <button type="button" className="viz-btn" onClick={copyLink}>{c.copyLink}</button>
            </div>
            <p className="viz-sr" aria-live="polite">{copyState === 'copied' ? c.copied : copyState === 'failed' ? c.copyFailed : ''}</p>
            {copyState && <p className="lab-copied" aria-hidden="true">{copyState === 'copied' ? c.copied : c.copyFailed}</p>}
            <div className="lab-kpis" aria-live="polite">
              {outputs.map((o, i) => {
                const change = formatChange(results[o.id], baseResults[o.id], language)
                return (
                  <div key={o.id} className={`lab-kpi${i === 0 ? ' lab-kpi--lead' : ''}`}>
                    <span className="lab-kpi-label">{pick(o.label, language)}</span>
                    <strong className="lab-kpi-value">{formatValue(results[o.id], o, language, currency)}</strong>
                    <span className={`lab-kpi-change${change ? ' is-changed' : ''}`}>
                      {change === 0 || change == null ? c.atBaseline : `${change} ${c.vsBaseline}`}
                    </span>
                  </div>
                )
              })}
            </div>
          </section>

          <section className="lab-panel" aria-labelledby="lab-sens-h">
            <div className="lab-panel-head">
              <h2 id="lab-sens-h">{c.sensitivity}</h2>
              <div className="lab-selects">
                <label>{c.vary}
                  <select value={sweep.input} onChange={(e) => setSweep((s) => ({ ...s, input: e.target.value }))}>
                    {inputs.map((i) => <option key={i.id} value={i.id}>{pick(i.label, language)}</option>)}
                  </select>
                </label>
                <label>{c.show}
                  <select value={sweep.output} onChange={(e) => setSweep((s) => ({ ...s, output: e.target.value }))}>
                    {outputs.map((o) => <option key={o.id} value={o.id}>{pick(o.label, language)}</option>)}
                  </select>
                </label>
              </div>
            </div>
            <Chart block={chart} language={language} />
          </section>

          <details className="lab-panel lab-details" open>
            <summary><h2>{c.formulas}</h2></summary>
            {outputs.map((o) => (
              <Formula key={o.id} output={o} values={values} results={results} specs={specs} language={language} currency={currency} />
            ))}
          </details>

          <details className="lab-panel lab-details">
            <summary><h2>{c.limitations}</h2></summary>
            <ul className="lab-limits">
              {(model.limitations[language] || model.limitations.en).map((t, i) => <li key={i}>{t}</li>)}
            </ul>
          </details>
        </div>
      </div>

      {(linkedArticles.length > 0 || linkedDatasets.length > 0) && (
        <section className="lab-related" aria-labelledby="lab-related-h">
          <h2 id="lab-related-h">{c.related}</h2>
          {linkedArticles.map((a) => (
            <Link key={a.slug} to={`/latest/${a.slug}`} className="lab-article">
              <span className="lt-type lt-type--analysis">{c.article}</span>
              <strong>{pick(a.title, language)}</strong>
              <span className="viz-muted">{pick(a.summary, language)}</span>
            </Link>
          ))}
          {linkedDatasets.map((d) => <DatasetCard key={d.dataset_id} dataset={d} language={language} />)}
        </section>
      )}
    </div>
  )
}
