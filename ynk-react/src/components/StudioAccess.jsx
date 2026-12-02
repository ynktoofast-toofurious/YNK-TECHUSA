import { useEffect, useRef, useState } from 'react'
import { useLanguage } from '../i18n/LanguageContext'
import { intakeEnabled, studioConfig, studioSignIn } from '../utils/intake'

const DEMO_URL = '/assets/idea-studio-demo.mp4?v=zoomed'

let googleScript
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

export default function StudioAccess({ children }) {
  const { t, language } = useLanguage()
  const c = t('project.studio')
  const [session, setSession] = useState(null)
  const [status, setStatus] = useState('loading')
  const [attempt, setAttempt] = useState(0)
  const [videoError, setVideoError] = useState(false)
  const buttonRef = useRef(null)

  useEffect(() => {
    if (!intakeEnabled || session) return
    let active = true
    let buttonObserver
    async function setup() {
      try {
        const config = await studioConfig()
        if (!active) return
        if (!config.ok || !config.ready || !config.clientId) { setStatus('unavailable'); return }
        const google = await loadGoogle()
        if (!active) return
        google.initialize({
          client_id: config.clientId,
          auto_select: false,
          callback: async ({ credential }) => {
            if (!active) return
            setStatus('verifying')
            try {
              const result = await studioSignIn(credential)
              if (!active) return
              if (!result.ok || !(result.expires > Date.now())) throw new Error('Google sign-in verification failed.')
              setSession({ token: credential, expires: result.expires })
            } catch (err) {
              console.error('Studio sign-in:', err)
              if (active) setStatus('failed')
            }
          },
        })
        let lastWidth = 0
        const renderButton = () => {
          if (!active || !buttonRef.current) return
          const width = Math.floor(Math.min(320, buttonRef.current.clientWidth))
          if (!width || width === lastWidth) return
          lastWidth = width
          buttonRef.current.replaceChildren()
          google.renderButton(buttonRef.current, {
            type: 'standard',
            theme: 'filled_black',
            shape: 'pill',
            size: 'large',
            text: 'signin_with',
            width: String(width),
            locale: language,
          })
        }
        renderButton()
        buttonObserver = new ResizeObserver(renderButton)
        buttonObserver.observe(buttonRef.current)
        setStatus('ready')
      } catch (err) {
        console.error('Studio sign-in setup:', err)
        if (active) setStatus('unavailable')
      }
    }
    setup()
    return () => { active = false; buttonObserver?.disconnect() }
  }, [attempt, language, session])

  useEffect(() => {
    if (!session) return
    const timer = setTimeout(() => { setSession(null); setStatus('expired') }, Math.max(0, session.expires - Date.now()))
    return () => clearTimeout(timer)
  }, [session])

  if (!intakeEnabled) return null

  return (
    <div className="is-access">
      <section className="is-demo" aria-labelledby="studio-demo-title">
        <video
          className="is-demo-screen"
          src={DEMO_URL}
          controls
          autoPlay
          loop
          playsInline
          muted
          preload="metadata"
          aria-labelledby="studio-demo-title"
          aria-describedby="studio-demo-description"
          onError={(event) => {
            console.error('Studio demo video playback error:', event.currentTarget.error?.code)
            setVideoError(true)
          }}
        >
          {c.access.videoUnavailable} <a href={DEMO_URL}>{c.access.videoDownload}</a>
        </video>
        <h2 id="studio-demo-title">{c.access.videoTitle}</h2>
        <p id="studio-demo-description">{c.access.videoText}</p>
        {videoError && <p role="alert">{c.access.videoUnavailable} <a className="hub-link" href={DEMO_URL}>{c.access.videoDownload}</a></p>}
      </section>
      {session ? (
        <>
          <div className="is-account">
            <span>{c.access.signedIn}</span>
            <button type="button" className="btn btn-ghost hub-btn-round" onClick={() => {
              window.google?.accounts?.id.disableAutoSelect()
              setSession(null)
              setStatus('loading')
            }}>{c.access.signOut}</button>
          </div>
          {children(session.token)}
        </>
      ) : (
        <section className="is-shield" aria-labelledby="studio-access-title">
          <span className="section-tag">{c.tag}</span>
          <span className="is-shield-icon" aria-hidden="true">
            <svg viewBox="0 0 48 48" width="48" height="48" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M24 3 6 10v12c0 12 18 23 18 23s18-11 18-23V10z" />
              <rect x="17" y="21" width="14" height="12" rx="2" /><path d="M20 21v-4a4 4 0 0 1 8 0v4" />
            </svg>
          </span>
          <h2 className="hub-title" id="studio-access-title"><span className="text-gradient">{c.access.title}</span></h2>
          <p>{c.access.text}</p>
          <div className="is-signin-panel">
            <div className="is-google-button" ref={buttonRef} hidden={status === 'unavailable' || status === 'verifying'} />
            <p role="status" aria-live="polite">
              {status === 'ready' ? c.access.privacy : c.access[status]}
            </p>
            {(status === 'unavailable' || status === 'failed') && <button type="button" className="btn btn-ghost hub-btn-round" onClick={() => {
              buttonRef.current?.replaceChildren()
              setStatus('loading')
              setAttempt((n) => n + 1)
            }}>{c.access.retry}</button>}
          </div>
          <a className="hub-link" href="#project-brief">{c.access.brief}</a>
        </section>
      )}
    </div>
  )
}
