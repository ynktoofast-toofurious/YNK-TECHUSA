import { useCallback, useEffect, useRef, useState } from 'react'
import { IdentityContext } from './IdentityContext'
import { intakeEnabled, studioSession, studioSignIn, studioSignOut } from '../utils/intake'

const STORAGE_KEY = 'ynk-google-session'
const SESSION_RE = /^YNK-SESSION-[a-f0-9]{64}$/

function storedToken() {
  try { return localStorage.getItem(STORAGE_KEY) || '' } catch (err) {
    console.warn('Cannot read remembered Google sign-in:', err)
    return ''
  }
}

function remember(token) {
  try {
    if (token) localStorage.setItem(STORAGE_KEY, token)
    else localStorage.removeItem(STORAGE_KEY)
    return true
  } catch (err) {
    console.warn('Cannot update remembered Google sign-in:', err)
    return false
  }
}

export default function IdentityProvider({ children }) {
  const [initialToken] = useState(storedToken)
  const [session, setSession] = useState(null)
  const [restoring, setRestoring] = useState(Boolean(initialToken && intakeEnabled))
  const [verifying, setVerifying] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [signInOpen, setSignInOpen] = useState(false)
  const [error, setError] = useState('')
  const [storageWarning, setStorageWarning] = useState(false)
  const revision = useRef(0)

  useEffect(() => {
    if (!intakeEnabled) return
    let active = true
    const invalidateRequest = () => { revision.current++ }
    const restore = async (token) => {
      const request = ++revision.current
      try {
        const result = await studioSession(token)
        if (!active || request !== revision.current) return
        if (!result.ok || !(result.expires > Date.now()) || !SESSION_RE.test(token)) {
          if (result.error === 'auth_required') {
            setStorageWarning(!remember(''))
            setSession(null)
            setError('expired')
            return
          }
          throw new Error(result.error || 'Invalid session response.')
        }
        setSession({ token, expires: result.expires, greeting: result.greeting || '' })
        setError('')
      } catch (err) {
        console.error('Restoring Google sign-in:', err)
        if (active && request === revision.current) {
          setSession(null)
          setError('restoreFailed')
        }
      } finally {
        if (active && request === revision.current) setRestoring(false)
      }
    }
    if (initialToken) restore(initialToken)
    const onStorage = (event) => {
      if (event.key !== STORAGE_KEY && event.key !== null) return
      const token = event.key === null ? '' : event.newValue
      setSession(null)
      setError('')
      setVerifying(false)
      setSigningOut(false)
      if (token) { setRestoring(true); restore(token) }
      else { invalidateRequest(); setRestoring(false) }
    }
    window.addEventListener('storage', onStorage)
    return () => { active = false; invalidateRequest(); window.removeEventListener('storage', onStorage) }
  }, [initialToken])

  const signIn = useCallback(async (credential) => {
    const request = ++revision.current
    setVerifying(true)
    setError('')
    try {
      const result = await studioSignIn(credential)
      if (request !== revision.current) return
      if (!result.ok || !SESSION_RE.test(result.token) || !(result.expires > Date.now())) throw new Error(result.error || 'Invalid session response.')
      setStorageWarning(!remember(result.token))
      setSession({ token: result.token, expires: result.expires, greeting: result.greeting || '' })
      setSignInOpen(false)
    } catch (err) {
      console.error('Google sign-in:', err)
      if (request === revision.current) setError('failed')
    } finally {
      if (request === revision.current) { setVerifying(false); setRestoring(false) }
    }
  }, [])

  const signOut = async () => {
    if (!session || signingOut) return
    const request = ++revision.current
    setSigningOut(true)
    setError('')
    try {
      const result = await studioSignOut(session.token)
      if (request !== revision.current) return
      if (!result.ok) throw new Error(result.error || 'Session revocation failed.')
      setStorageWarning(!remember(''))
      setSession(null)
      setSignInOpen(false)
      window.google?.accounts?.id.disableAutoSelect()
    } catch (err) {
      console.error('Google sign-out:', err)
      if (request === revision.current) setError('signOutFailed')
    } finally {
      if (request === revision.current) setSigningOut(false)
    }
  }

  useEffect(() => {
    if (!session) return
    const expire = () => {
      if (session.expires > Date.now()) return
      revision.current++
      setStorageWarning(!remember(''))
      setSession(null)
      setError('expired')
      setVerifying(false)
      setSigningOut(false)
    }
    const timer = setInterval(expire, 60000)
    document.addEventListener('visibilitychange', expire)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', expire) }
  }, [session])

  return (
    <IdentityContext.Provider value={{
      session, restoring, verifying, signingOut, error, storageWarning, signIn, signOut,
      signInOpen, openSignIn: () => setSignInOpen(true), closeSignIn: () => setSignInOpen(false),
    }}>
      {children}
    </IdentityContext.Provider>
  )
}
