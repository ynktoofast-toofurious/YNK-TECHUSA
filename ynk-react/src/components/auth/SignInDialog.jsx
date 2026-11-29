import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../i18n/LanguageContext'
import GoogleButton from './GoogleButton'
import authCopy from './copy'
import './auth.css'

// Sign in and Create account are the same Google step; the tabs only change the wording.
export default function SignInDialog() {
  const { dialog, openSignIn, closeSignIn, signInWithGoogle } = useAuth()
  const { language } = useLanguage()
  const c = authCopy(language)
  const [state, setState] = useState({ busy: false, error: '' })
  const panel = useRef(null)
  const mode = dialog === 'signup' ? 'signup' : 'signin'

  useEffect(() => {
    if (!dialog) return undefined
    const onKey = (e) => { if (e.key === 'Escape') closeSignIn() }
    document.addEventListener('keydown', onKey)
    const previous = document.activeElement
    panel.current?.focus()
    return () => {
      document.removeEventListener('keydown', onKey)
      if (previous && typeof previous.focus === 'function') previous.focus()
    }
  }, [dialog, closeSignIn])

  const onCredential = useCallback(async (credential) => {
    setState({ busy: true, error: '' })
    const res = await signInWithGoogle(credential)
    if (res.ok) {
      setState({ busy: false, error: '' })
      closeSignIn()
    } else {
      setState({ busy: false, error: c.errors[res.reason] || c.errors.failed })
    }
  }, [signInWithGoogle, closeSignIn, c])

  const onUnavailable = useCallback(() => setState({ busy: false, error: c.errors.unavailable }), [c])

  if (!dialog) return null
  const switchTo = (next) => { setState({ busy: false, error: '' }); openSignIn(next) }

  return (
    <div className="auth-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) closeSignIn() }}>
      <div className="auth-panel" role="dialog" aria-modal="true" aria-labelledby="auth-title" tabIndex={-1} ref={panel}>
        <button type="button" className="auth-close" onClick={closeSignIn} aria-label={c.close}>×</button>
        <div className="auth-tabs" role="tablist" aria-label={c.account}>
          {['signin', 'signup'].map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} className={`auth-tab${mode === m ? ' active' : ''}`}
              onClick={() => switchTo(m)}>
              {m === 'signin' ? c.signIn : c.createAccount}
            </button>
          ))}
        </div>
        <h2 id="auth-title">{c.titles[mode]}</h2>
        <p className="auth-text">{c.texts[mode]}</p>

        {state.busy
          ? <p className="auth-muted" role="status">{c.busy}</p>
          : <GoogleButton key={`${mode}-${language}`} mode={mode} language={language} onCredential={onCredential} onUnavailable={onUnavailable} loadingText={c.loading} />}
        {state.error && <p className="auth-error" role="alert">{state.error}</p>}

        <p className="auth-muted">{c.remember}</p>
        <p className="auth-muted">{c.privacy}</p>
      </div>
    </div>
  )
}
