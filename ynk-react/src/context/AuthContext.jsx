import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { authGoogle, authSession } from '../utils/intake'

// A signed-in member: { session, expires, user: { name, email } }. The session is signed by the YNK Apps Script
// and kept on this device for a year; each visit renews it, so a returning member is never asked to sign in again.
const KEY = 'ynk-member'
const AuthContext = createContext(null)

function readSaved() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null')
    return saved && saved.session && saved.expires > Date.now() ? saved : null
  } catch {
    return null
  }
}

function save(member) {
  try {
    if (member) localStorage.setItem(KEY, JSON.stringify(member))
    else localStorage.removeItem(KEY)
  } catch { /* storage unavailable: signed in for this visit only */ }
}

const fromResponse = (res) => ({ session: res.session, expires: res.expires, user: res.user })

export function AuthProvider({ children }) {
  const [member, setMember] = useState(readSaved)
  const [dialog, setDialog] = useState(null) // 'signin' | 'signup' | null

  // Once per page load: renew for another year, or sign out if the account was removed. Offline keeps the saved session.
  useEffect(() => {
    const saved = readSaved()
    if (!saved) return undefined
    let active = true
    authSession(saved.session).then((res) => {
      if (!active || !res) return
      const next = res.valid ? fromResponse(res) : null
      save(next)
      setMember(next)
    })
    return () => { active = false }
  }, [])

  // Resolves to { ok: true } or { ok: false, reason: 'blocked' | 'unavailable' | 'failed' }.
  const signInWithGoogle = useCallback(async (credential) => {
    const res = await authGoogle(credential)
    if (!res || res.ok === false) return { ok: false, reason: 'unavailable' }
    if (res.error === 'not_configured') return { ok: false, reason: 'unavailable' }
    if (res.blocked) return { ok: false, reason: 'blocked' }
    if (!res.valid) return { ok: false, reason: 'failed' }
    const next = fromResponse(res)
    save(next)
    setMember(next)
    return { ok: true, isNew: Boolean(res.isNew) }
  }, [])

  const signOut = useCallback(() => {
    save(null)
    setMember(null)
    // Stops Google from signing the same account back in automatically on this device.
    try { window.google?.accounts?.id?.disableAutoSelect() } catch { /* Google script not loaded */ }
  }, [])

  const value = useMemo(() => ({
    member,
    user: member ? member.user : null,
    signInWithGoogle,
    signOut,
    dialog,
    openSignIn: (mode = 'signin') => setDialog(mode),
    closeSignIn: () => setDialog(null),
  }), [member, signInWithGoogle, signOut, dialog])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  return useContext(AuthContext)
}
