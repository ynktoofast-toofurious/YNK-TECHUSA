import { authConfig } from '../../utils/intake'

// Google Identity Services, loaded only when a sign-in button is shown (never on ordinary page views).
// The site's Content Security Policy must allow https://accounts.google.com/gsi/ (see the setup notes).
const GIS_SRC = 'https://accounts.google.com/gsi/client'
let gisPromise = null
let clientPromise = null

export function loadGoogle() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google)
  if (!gisPromise) {
    gisPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = GIS_SRC
      script.async = true
      script.onload = () => (window.google?.accounts?.id ? resolve(window.google) : reject(new Error('google_unavailable')))
      script.onerror = () => reject(new Error('google_unavailable'))
      document.head.appendChild(script)
    }).catch((err) => {
      gisPromise = null
      throw err
    })
  }
  return gisPromise
}

export function googleClientId() {
  if (!clientPromise) {
    clientPromise = authConfig().then((id) => {
      if (!id) {
        clientPromise = null
        throw new Error('google_not_configured')
      }
      return id
    })
  }
  return clientPromise
}
