import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { useIdentity } from '../context/IdentityContext'
import { useLanguage } from '../i18n/LanguageContext'
import GoogleSignIn from './GoogleSignIn'

export default function AccountDialog() {
  const { t } = useLanguage()
  const c = t('project.studio.access')
  const { session, signInOpen, closeSignIn, signOut, signingOut, error } = useIdentity()
  const dialogRef = useRef(null)

  useEffect(() => {
    if (signInOpen) dialogRef.current.showModal()
    else dialogRef.current.close()
  }, [signInOpen])

  return (
    <dialog className="account-dialog" ref={dialogRef} aria-labelledby="account-dialog-title" onCancel={closeSignIn} onKeyDown={(event) => {
      if (event.key === 'Escape') { event.preventDefault(); closeSignIn() }
    }}>
      <button type="button" className="account-dialog-close btn btn-ghost" onClick={closeSignIn} aria-label={c.close}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" /></svg>
      </button>
      <span className="section-tag">YNK Tech</span>
      <h2 id="account-dialog-title">{session ? (session.greeting ? c.greeting.replace('{name}', session.greeting) : c.signedIn) : c.signUpTitle}</h2>
      {signInOpen && (session ? (
        <>
          <Link className="btn btn-primary hub-btn-round" to="/start-project#studio" onClick={closeSignIn}>{t('hubNav.startProject')}</Link>
          <button type="button" className="btn btn-ghost hub-btn-round" disabled={signingOut} onClick={signOut}>{signingOut ? c.signingOut : c.signOut}</button>
          {error && <p className="sp-error" role="alert">{c[error]}</p>}
        </>
      ) : <GoogleSignIn />)}
    </dialog>
  )
}
