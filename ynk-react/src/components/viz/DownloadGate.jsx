import { useAuth } from '../../context/AuthContext'
import { useCanDownload } from '../../utils/downloads'
import vizCopy from './copy'

// Shows its download buttons to members and approved requesters; everyone else gets one "Sign in to download" button.
export default function DownloadGate({ language = 'en', children }) {
  const canDownload = useCanDownload()
  const { openSignIn } = useAuth()
  const c = vizCopy(language)
  if (canDownload) return children
  return (
    <button type="button" className="viz-btn viz-btn--locked" title={c.downloadsHelp} onClick={() => openSignIn('signup')}>
      <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="4" y="11" width="16" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      </svg>
      {c.signInToDownload}
    </button>
  )
}
