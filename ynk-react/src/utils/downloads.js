import { useAuth } from '../context/AuthContext'
import { hasAnyFullAccess } from './fullAccess'

// Downloads (dataset files, chart and table CSV) are for signed-in members and visitors whose access request
// was approved (their personal link is remembered on this device). This only hides the buttons: data files are
// static files on the site, like the articles.
export function useCanDownload() {
  const { member } = useAuth()
  return Boolean(member) || hasAnyFullAccess()
}
