import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../i18n/LanguageContext'
import authCopy from './copy'
import './auth.css'

// Navbar control: "Sign in" for visitors; the member's first name with a small menu (email, Sign out) once signed in.
export default function MemberMenu() {
  const { user, openSignIn, signOut } = useAuth()
  const { language } = useLanguage()
  const c = authCopy(language)
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  const location = useLocation()
  const [lastPath, setLastPath] = useState(location.pathname)
  if (location.pathname !== lastPath) {
    setLastPath(location.pathname)
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return undefined
    const onDown = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false) }
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (!user) {
    return (
      <button type="button" className="nav-member-btn" aria-label={c.signIn} title={c.signIn} onClick={() => openSignIn('signin')}>
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        </svg>
        <span>{c.signIn}</span>
      </button>
    )
  }

  const first = (user.name || user.email || '').split(/\s+/)[0]
  return (
    <div className="nav-member" ref={box}>
      <button type="button" className="nav-member-btn nav-member-btn--in" aria-label={`${c.account}: ${user.name || user.email}`} title={user.email} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="nav-member-avatar" aria-hidden="true">{(first[0] || '?').toUpperCase()}</span>
        <span className="nav-member-name">{first}</span>
      </button>
      {open && (
        <div className="nav-member-menu" role="menu">
          <p className="nav-member-who">{c.signedInAs}<strong>{user.email}</strong></p>
          <button type="button" role="menuitem" className="nav-member-out" onClick={() => { setOpen(false); signOut() }}>{c.signOut}</button>
        </div>
      )}
    </div>
  )
}
