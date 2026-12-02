import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { useIdentity } from '../context/IdentityContext'
import { useLanguage } from '../i18n/LanguageContext'
import GoogleSignIn from './GoogleSignIn'
import { ArrowRight } from './Icons'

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
      <div className="account-brand">
        <span className="account-brand-mark" aria-hidden="true">YNK</span>
        <span>YNK Tech<span className="account-brand-label">{t('project.studio.tag')}</span></span>
      </div>
      <h2 id="account-dialog-title">{session ? (session.greeting ? c.greeting.replace('{name}', session.greeting) : c.signedIn) : c.signUpTitle}</h2>
      <p className="account-intro">{session ? c.accountReady : c.signUpText}</p>
      {signInOpen && (session ? (
        <div className="account-actions">
          <Link className="btn btn-primary hub-btn-round" to="/start-project#studio" onClick={closeSignIn}>{t('hubNav.startProject')}</Link>
          <button type="button" className="btn btn-ghost hub-btn-round" disabled={signingOut} onClick={signOut}>{signingOut ? c.signingOut : c.signOut}</button>
          {error && <p className="sp-error" role="alert">{c[error]}</p>}
        </div>
      ) : <GoogleSignIn />)}
      <Link className="account-brief" to="/start-project#project-brief" onClick={closeSignIn}>{c.brief}<ArrowRight size={16} /></Link>
    </dialog>
  )
}
