import { useRef, useState } from 'react'
import { useLanguage } from '../i18n/LanguageContext'
import { useIdentity } from '../context/IdentityContext'
import { intakeEnabled } from '../utils/intake'
import GoogleSignIn from './GoogleSignIn'

const DEMO_URL = '/assets/idea-studio-demo.mp4?v=zoomed'

export default function StudioAccess({ children }) {
  const { t } = useLanguage()
  const c = t('project.studio')
  const { session, restoring, signOut, signingOut, error, storageWarning } = useIdentity()
  const videoRef = useRef(null)
  const [videoError, setVideoError] = useState(false)
  const [videoPaused, setVideoPaused] = useState(true)
  const toggleVideo = (video) => {
    if (video.paused) {
      video.play().catch((err) => {
        if (err.name === 'AbortError') return
        console.error('Studio demo playback:', err)
        setVideoError(true)
      })
    } else video.pause()
  }

  if (!intakeEnabled) return null

  return (
    <div className="is-access">
      <section className="is-demo" aria-labelledby="studio-demo-title">
        <div className="is-demo-player">
          <video
            ref={videoRef}
            className="is-demo-screen"
            src={DEMO_URL}
            autoPlay
            loop
            playsInline
            muted
            preload="metadata"
            disablePictureInPicture
            role="button"
            tabIndex={0}
            aria-label={videoPaused ? c.access.videoPlay : c.access.videoPause}
            aria-describedby="studio-demo-description"
            onClick={(event) => toggleVideo(event.currentTarget)}
            onKeyDown={(event) => {
              if (event.key !== ' ' && event.key !== 'Enter') return
              event.preventDefault()
              toggleVideo(event.currentTarget)
            }}
            onPlay={() => {
              setVideoPaused(false)
              setVideoError(false)
            }}
            onPause={() => setVideoPaused(true)}
            onError={(event) => {
              console.error('Studio demo video playback error:', event.currentTarget.error?.code)
              setVideoError(true)
            }}
          >
            {c.access.videoUnavailable} <a href={DEMO_URL}>{c.access.videoDownload}</a>
          </video>
          {videoPaused && (
            <button type="button" className="is-demo-play" onClick={() => toggleVideo(videoRef.current)}>
              {c.access.videoPlay}
            </button>
          )}
        </div>
        <h2 id="studio-demo-title">{c.access.videoTitle}</h2>
        <p id="studio-demo-description">{c.access.videoText}</p>
        {videoError && <p role="alert">{c.access.videoUnavailable} <a className="hub-link" href={DEMO_URL}>{c.access.videoDownload}</a></p>}
      </section>
      {session ? (
        <>
          <div className="is-account">
            <span>{session.greeting ? c.access.greeting.replace('{name}', session.greeting) : c.access.signedIn}</span>
            <button type="button" className="btn btn-ghost hub-btn-round" disabled={signingOut} onClick={signOut}>{signingOut ? c.access.signingOut : c.access.signOut}</button>
            {error && <p className="sp-error" role="alert">{c.access[error]}</p>}
            {storageWarning && <p role="status">{c.access.storageWarning}</p>}
          </div>
          {children(session.token)}
        </>
      ) : (
        <section className="is-shield" aria-labelledby="studio-access-title">
          <div className="is-shield-copy">
            <span className="is-shield-icon" aria-hidden="true">
              <svg viewBox="0 0 48 48" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M24 3 6 10v12c0 12 18 23 18 23s18-11 18-23V10z" />
                <rect x="17" y="21" width="14" height="12" rx="2" /><path d="M20 21v-4a4 4 0 0 1 8 0v4" />
              </svg>
            </span>
            <span className="section-tag">{c.tag}</span>
            <h2 className="hub-title" id="studio-access-title"><span className="text-gradient">{c.access.title}</span></h2>
            <p>{c.access.text}</p>
          </div>
          {restoring ? <p role="status">{c.access.restoring}</p> : <GoogleSignIn />}
          <a className="hub-link is-shield-brief" href="#project-brief">{c.access.brief}</a>
        </section>
      )}
    </div>
  )
}
