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
          const width = Math.floor(Math.min(320, buttonRef.current.clientWidth))
          if (!width || width === lastWidth) return
          lastWidth = width
          buttonRef.current.replaceChildren()
          google.renderButton(buttonRef.current, {
            type: 'standard', theme: 'filled_black', shape: 'pill', size: 'large',
            text: 'signin_with', width: String(width), locale: language,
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
    <div className="is-signin-panel">
      <div className="is-google-button" ref={buttonRef} hidden={status === 'unavailable' || verifying || restoring} />
      <p role="status" aria-live="polite">
        {restoring ? c.restoring : verifying ? c.verifying : status === 'ready' ? c.privacy : c[status]}
      </p>
      {error && <p className="sp-error" role="alert">{c[error]}</p>}
      {storageWarning && <p role="status">{c.storageWarning}</p>}
      {status === 'unavailable' && <button type="button" className="btn btn-ghost hub-btn-round" onClick={() => {
        buttonRef.current?.replaceChildren()
        setStatus('loading')
        setAttempt((n) => n + 1)
      }}>{c.retry}</button>}
      <p>{c.remember}</p>
    </div>
  )
}
