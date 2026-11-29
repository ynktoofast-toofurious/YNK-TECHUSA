import { useEffect, useRef, useState } from 'react'
import { googleClientId, loadGoogle } from './google'

// Google's own "Sign in with Google" button (required by Google's branding rules), rendered by Google Identity Services.
// auto_select lets a returning visitor with one Google session continue without picking an account again.
export default function GoogleButton({ mode = 'signin', language = 'en', onCredential, onUnavailable, loadingText }) {
  const slot = useRef(null)
  const handlers = useRef({ onCredential, onUnavailable })
  const [status, setStatus] = useState('loading') // loading | ready | failed

  useEffect(() => {
    handlers.current = { onCredential, onUnavailable }
  }, [onCredential, onUnavailable])

  useEffect(() => {
    let active = true
    Promise.all([googleClientId(), loadGoogle()])
      .then(([clientId, google]) => {
        if (!active || !slot.current) return
        google.accounts.id.initialize({
          client_id: clientId,
          callback: (res) => res && res.credential && handlers.current.onCredential?.(res.credential),
          auto_select: true,
          cancel_on_tap_outside: true,
          use_fedcm_for_prompt: true,
          ux_mode: 'popup',
        })
        google.accounts.id.renderButton(slot.current, {
          type: 'standard',
          theme: 'filled_black',
          size: 'large',
          shape: 'pill',
          text: mode === 'signup' ? 'signup_with' : 'signin_with',
          logo_alignment: 'left',
          width: Math.min(320, slot.current.clientWidth || 320),
          locale: language,
        })
        setStatus('ready')
      })
      .catch(() => {
        if (!active) return
        setStatus('failed')
        handlers.current.onUnavailable?.()
      })
    return () => { active = false }
  }, [mode, language])

  return (
    <div className="auth-gbtn">
      <div ref={slot} className="auth-gbtn-slot" />
      {status === 'loading' && loadingText && <p className="auth-muted" role="status">{loadingText}</p>}
    </div>
  )
}
