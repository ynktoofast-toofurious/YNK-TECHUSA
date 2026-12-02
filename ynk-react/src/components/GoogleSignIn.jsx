import { useEffect, useRef, useState } from 'react'
import { useLanguage } from '../i18n/LanguageContext'
import { useIdentity } from '../context/IdentityContext'
import { studioConfig } from '../utils/intake'

let googleScript
let initializedClient = ''
let handleCredential

function loadGoogle() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id)
  if (!googleScript) {
    googleScript = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      const timer = setTimeout(() => { script.remove(); reject(new Error('Google sign-in timed out.')) }, 15000)
      script.src = 'https://accounts.google.com/gsi/client'
      script.async = true
      script.onload = () => {
        clearTimeout(timer)
        if (window.google?.accounts?.id) resolve(window.google.accounts.id)
        else reject(new Error('Google sign-in did not load.'))
      }
      script.onerror = () => { clearTimeout(timer); script.remove(); reject(new Error('Google sign-in was blocked.')) }
      document.head.appendChild(script)
    }).catch((err) => { googleScript = null; throw err })
  }
  return googleScript
}

export default function GoogleSignIn() {
  const { t, language } = useLanguage()
  const c = t('project.studio.access')
  const { signIn, restoring, verifying, error, storageWarning } = useIdentity()
  const [status, setStatus] = useState('loading')
  const [attempt, setAttempt] = useState(0)
  const buttonRef = useRef(null)

  useEffect(() => {
    let active = true
    let observer
    async function setup() {
      try {
        const config = await studioConfig()
        if (!active) return
        if (!config.ok || !config.clientId) { setStatus('unavailable'); return }
        const google = await loadGoogle()
        if (!active) return
        handleCredential = signIn
        if (initializedClient !== config.clientId) {
          google.initialize({ client_id: config.clientId, auto_select: false, callback: ({ credential }) => handleCredential(credential) })
          initializedClient = config.clientId
        }
        let lastWidth = 0
        const renderButton = () => {
          if (!active || !buttonRef.current) return
          const width = Math.floor(Math.min(360, buttonRef.current.clientWidth))
          if (!width || width === lastWidth) return
          lastWidth = width
          buttonRef.current.replaceChildren()
          google.renderButton(buttonRef.current, {
            type: 'standard', theme: 'outline', shape: 'pill', size: 'large',
            text: 'continue_with', width: String(width), locale: language,
          })
        }
        renderButton()
        observer = new ResizeObserver(renderButton)
        observer.observe(buttonRef.current)
        setStatus('ready')
      } catch (err) {
        console.error('Google sign-in setup:', err)
        if (active) setStatus('unavailable')
      }
    }
    setup()
    return () => { active = false; observer?.disconnect() }
  }, [attempt, language, signIn])

  return (
    <div className="is-signin-panel" aria-busy={restoring || verifying || status === 'loading'}>
      <div className="is-google-button" ref={buttonRef} hidden={status === 'unavailable' || verifying || restoring} />
      {(restoring || verifying || status !== 'ready') && <p className="is-signin-status" role="status" aria-live="polite">
        {restoring ? c.restoring : verifying ? c.verifying : c[status]}
      </p>}
      {error && <p className="sp-error" role="alert">{c[error]}</p>}
      {storageWarning && <p role="status">{c.storageWarning}</p>}
      {status === 'unavailable' && <button type="button" className="btn btn-ghost hub-btn-round" onClick={() => {
        buttonRef.current?.replaceChildren()
        setStatus('loading')
        setAttempt((n) => n + 1)
      }}>{c.retry}</button>}
      <p className="is-signin-privacy">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="3" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>
        <span>{c.privacy}</span>
      </p>
      <p className="is-signin-remember">{c.remember}</p>
    </div>
  )
}
