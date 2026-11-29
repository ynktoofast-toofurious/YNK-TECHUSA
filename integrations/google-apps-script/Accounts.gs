/* ---------------- Member accounts: Continue with Google ---------------- */

// Google proves who a visitor is with a signed ID token. This script checks that token with Google, records the
// member in the Members tab and returns a session signed with SESSION_SECRET. The site keeps the session for a
// year and renews it on each visit, so a returning member is never asked to sign in again on that device.
// Setup: Script Property GOOGLE_CLIENT_ID = the OAuth web client ID from Google Cloud (see the site PR).
// To remove someone, set their status to "blocked" in the Members tab; their next visit signs them out.

const MEMBERS_TAB = 'Members'
const MEMBER_HEADERS = ['google_id', 'email', 'name', 'status', 'created_at', 'last_seen', 'sign_ins']
const SESSION_DAYS = 365
const GOOGLE_ISSUERS = ['accounts.google.com', 'https://accounts.google.com']
const GOOGLE_ID_RE = /^[0-9]{5,40}$/
const SESSION_RE = /^([0-9]{5,40})\.([0-9a-z]{1,10})\.([A-Za-z0-9_-]{32})$/

function googleClientId_() {
  return str_(PropertiesService.getScriptProperties().getProperty('GOOGLE_CLIENT_ID'))
}

function sessionSecret_() {
  const props = PropertiesService.getScriptProperties()
  let secret = props.getProperty('SESSION_SECRET')
  if (!secret) {
    secret = Utilities.getUuid() + Utilities.getUuid()
    props.setProperty('SESSION_SECRET', secret)
  }
  return secret
}

function sessionToken_(googleId, expiresMs) {
  const exp = Math.floor(expiresMs / 1000).toString(36)
  const sig = Utilities.computeHmacSha256Signature(`member|${googleId}|${exp}`, sessionSecret_())
  return `${googleId}.${exp}.${Utilities.base64EncodeWebSafe(sig).replace(/=+$/, '').slice(0, 32)}`
}

// Returns the Google ID inside a valid, unexpired session, or ''. Compares in constant time.
function sessionMember_(token) {
  const m = str_(token).match(SESSION_RE)
  if (!m) return ''
  const expiresMs = parseInt(m[2], 36) * 1000
  if (!(expiresMs > Date.now())) return ''
  const expected = sessionToken_(m[1], expiresMs)
  const given = m[0]
  let diff = expected.length ^ given.length
  for (let i = 0; i < Math.min(expected.length, given.length); i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i)
  return diff === 0 ? m[1] : ''
}

function membersSheet_() {
  const ss = SpreadsheetApp.openById(CONFIG.queueSheetId)
  let sheet = ss.getSheetByName(MEMBERS_TAB)
  if (!sheet) {
    sheet = ss.insertSheet(MEMBERS_TAB)
    sheet.getRange(1, 1, 1, MEMBER_HEADERS.length).setValues([MEMBER_HEADERS]).setFontWeight('bold')
    sheet.setFrozenRows(1)
  }
  return sheet
}

function findMember_(sheet, googleId) {
  const last = sheet.getLastRow()
  if (last < 2) return null
  const values = sheet.getRange(2, 1, last - 1, MEMBER_HEADERS.length).getValues()
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][0]) === googleId) {
      const row = {}
      MEMBER_HEADERS.forEach((h, c) => { row[h] = values[i][c] })
      row.rowNumber = i + 2
      return row
    }
  }
  return null
}

const memberView_ = (row) => ({ name: str_(row.name), email: str_(row.email) })
const issueSession_ = (googleId) => {
  const expires = Date.now() + SESSION_DAYS * 86400000
  return { session: sessionToken_(googleId, expires), expires }
}

// The site asks for the client ID when it shows a Google button, so it lives in one place (this project).
function authConfig_() {
  const clientId = googleClientId_()
  return clientId ? { ok: true, clientId } : { ok: true, clientId: null }
}

// Checks a Google ID token with Google, then signs the member in (creating the account on first use).
function authGoogle_(b) {
  if (!rateLimit_('auth:all', 300, 600)) return { ok: false, error: 'rate_limited' }
  const clientId = googleClientId_()
  if (!clientId) return { ok: true, valid: false, error: 'not_configured' }
  const credential = str_(b.credential)
  if (credential.length > 4096 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credential)) return { ok: true, valid: false }

  const res = UrlFetchApp.fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`, { muteHttpExceptions: true })
  if (res.getResponseCode() !== 200) return { ok: true, valid: false }
  let info
  try { info = JSON.parse(res.getContentText()) } catch (e) { return { ok: true, valid: false } }
  const verified = info.email_verified === true || info.email_verified === 'true'
  if (info.aud !== clientId || GOOGLE_ISSUERS.indexOf(info.iss) < 0 || !verified ||
    !(Number(info.exp) * 1000 > Date.now()) || !GOOGLE_ID_RE.test(str_(info.sub))) {
    return { ok: true, valid: false }
  }

  const googleId = str_(info.sub)
  const email = cleanInput_(info.email, 200).toLowerCase()
  const name = cleanInput_(info.name || info.given_name || email.split('@')[0], 120)
  const lock = LockService.getScriptLock()
  if (!lock.tryLock(15000)) return { ok: false, error: 'busy' }
  try {
    const sheet = membersSheet_()
    const row = findMember_(sheet, googleId)
    const now = new Date()
    if (row && str_(row.status).toLowerCase() === 'blocked') return { ok: true, valid: false, blocked: true }
    if (row) {
      sheet.getRange(row.rowNumber, 2, 1, 6).setValues([[safeCell_(email), safeCell_(name), str_(row.status) || 'active',
        row.created_at || now, now, (Number(row.sign_ins) || 0) + 1]])
    } else {
      sheet.appendRow([`'${googleId}`, safeCell_(email), safeCell_(name), 'active', now, now, 1])
    }
    return Object.assign({ ok: true, valid: true, isNew: !row, user: { name, email } }, issueSession_(googleId))
  } finally {
    lock.releaseLock()
  }
}

// Renews a session on each visit (another full year), unless the member was blocked or removed.
function authSession_(b) {
  if (!rateLimit_('auth:all', 300, 600)) return { ok: false, error: 'rate_limited' }
  const googleId = sessionMember_(b.session)
  if (!googleId) return { ok: true, valid: false }
  const sheet = membersSheet_()
  const row = findMember_(sheet, googleId)
  if (!row || str_(row.status).toLowerCase() === 'blocked') return { ok: true, valid: false }
  // Record the visit at most once a day, to keep sheet writes low.
  const last = row.last_seen instanceof Date ? row.last_seen.getTime() : 0
  if (Date.now() - last > 86400000) sheet.getRange(row.rowNumber, 6).setValue(new Date())
  return Object.assign({ ok: true, valid: true, user: memberView_(row) }, issueSession_(googleId))
}
