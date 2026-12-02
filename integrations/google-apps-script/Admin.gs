/**
 * YNK Tech Admin: private approve/reject console + public intake endpoint.
 *
 * Console (private): Deploy > Test deployments > Web app URL (ends in /dev). Only project editors can open it,
 *   behind your Google sign-in and 2-Step Verification. Every server call re-checks the signed-in user.
 * Intake (public): Deploy > New deployment > Web app, Execute as: Me, Who has access: Anyone.
 *   The website POSTs { action: 'request' | 'verify' } to its /exec URL. No admin data is ever returned.
 *
 * One-time: run setupAdmin() to create the Access_Requests tab and authorize email sending.
 * Optional Script Property ADMIN_EMAILS (comma separated) adds admins besides the script owner.
 */

const ADMIN = {
  requestsTab: 'Access_Requests',
  topicsTab: 'Topic_Requests',
  get driveRootIds() { return override_('DRIVE_ROOT_IDS') ? override_('DRIVE_ROOT_IDS').split(/[\s,]+/).filter(Boolean) : PRIVATE.driveRootIds },
  codeDays: 7,
  siteUrl: 'https://ynk-techusa.com',
  notifyEmail: 'yannicknkongolo7@gmail.com',
  get opsSheetId() { return override_('OPS_SHEET_ID') || PRIVATE.opsSheetId },
  opsTabs: [['Opportunity_Registry', 'Opportunities'], ['Research_Backlog', 'Research backlog'], ['Prototype_Tasks', 'Prototype tasks'], ['Review_Log', 'Review log']],
  industries: ['Healthcare', 'Finance', 'Education', 'Technology', 'Government', 'Retail', 'Data Engineering'],
}

const REQ_HEADERS = ['request_id', 'submitted_at', 'name', 'email', 'company', 'industry', 'reason', 'status',
  'decided_at', 'decided_by', 'decision_note', 'code_hash', 'code_expires_at']
const REQ = { pending: 'PENDING', approved: 'APPROVED', rejected: 'REJECTED', revoked: 'REVOKED' }
const TOPIC_HEADERS = ['request_id', 'submitted_at', 'topics', 'custom_topic', 'audience', 'email', 'language', 'status']
const TOPIC_STATUS = ['NEW', 'PLANNED', 'ARCHIVED']
const FULL_TAB = 'Full_Access_Requests'
const FULL_HEADERS = ['request_id', 'submitted_at', 'item_type', 'item_id', 'item_title', 'item_path', 'name', 'email', 'organization',
  'purpose', 'language', 'status', 'decided_at', 'decided_by', 'note', 'access_expires_at']
const FULL_TYPES = ['article', 'study', 'dataset', 'prototype', 'solution']
const FULL_PATH_RE = /^\/(?:latest|vault|solutions)(?:\/[a-z0-9-]{1,80})?$/
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/* ---------------- Web entry points ---------------- */

function doGet() {
  if (!isAdmin_()) {
    return HtmlService.createHtmlOutput('<p style="font-family:sans-serif;padding:24px">Not available.</p>').setTitle('YNK Tech')
  }
  return HtmlService.createHtmlOutputFromFile('Console')
    .setTitle('YNK Tech Admin')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
}

function doPost(e) {
  const raw = (e && e.postData && e.postData.contents) || '{}'
  if (raw.length > SECURITY.maxBody) return json_({ ok: false, error: 'bad_request' })
  let body
  try {
    body = JSON.parse(raw)
  } catch (err) {
    return json_({ ok: false, error: 'bad_request' })
  }
  if (!flatBody_(body)) return json_({ ok: false, error: 'bad_request' })
  const threat = scanBody_(body)
  if (threat) {
    const sample = body[threat.field] && typeof body[threat.field] === 'string' ? body[threat.field] : ''
    if (SECURITY.aiText[threat.field]) {
      securityLog_(`${body.action} (allowed)`, threat.field, threat.category, sample)
    } else {
      securityLog_(body.action, threat.field, threat.category, sample)
      return json_({ ok: false, error: 'blocked' })
    }
  }
  if (body.action === 'status') return json_({ ok: true, paused: servicePaused_() })
  let limited = ''
  try { limited = capacity_(str_(body.action)) } catch (err) { console.warn(`Capacity check failed: ${err.message || err}`) }
  if (limited) {
    capacityNote_(limited)
    return json_({ ok: false, error: limited })
  }
  try {
    if (body.action === 'request') return json_(intakeRequest_(body))
    if (body.action === 'verify') return json_(verifyCode_(body))
    if (body.action === 'topic') return json_(intakeTopic_(body))
    if (body.action === 'fullAccess') return json_(intakeFullAccess_(body))
    if (body.action === 'unlock') return json_(verifyUnlock_(body))
    if (body.action === 'ask') return json_(askHub_(body))
    if (body.action === 'studioConfig') return json_(studioConfig_())
    if (body.action === 'studioSignIn') return json_(studioSignIn_(body.token))
    if (body.action === 'studioSession') {
      const user = studioSessionRead_(body.token)
      return json_(user.error ? { ok: false, error: user.error } : { ok: true, expires: user.expires, greeting: user.greeting })
    }
    if (body.action === 'studioSignOut') return json_(studioSignOut_(body.token))
    if (body.action === 'prototype') return json_(studioPrototype_(body))
    if (body.action === 'prototypeStatus') return json_(studioStatus_(body))
    if (body.action === 'brief') return json_(intakeBrief_(body))
    if (body.action === 'quote') return json_(intakeQuote_(body))
    if (body.action === 'slots') return json_(bookingSlotsAction_())
    if (body.action === 'book') return json_(bookingBook_(body))
    if (body.action === 'ticket') return json_(studioTicket_(body))
    if (body.action === 'pass') return json_(studioPassCheck_(body))
    if (body.action === 'passRequest') return json_(studioPassRequest_(body))
    return json_({ ok: false, error: 'unknown_action' })
  } catch (err) {
    console.error(err)
    capacityNote_('busy')
    return json_({ ok: false, error: 'server_error' })
  }
}

/* ---------------- Capacity: soft limits instead of outages ---------------- */

// Apps Script and Gmail have hard daily quotas; staying under them keeps the hub up. Visitors who hit a cap
// get 'busy' or 'paused', which the site turns into a friendly "short break" notice.
const CAPACITY = {
  perMinute: 120,
  perHour: 3000,
  mailReserve: 15,
  mails: { request: 2, fullAccess: 1, ticket: 2, brief: 2, quote: 1, passRequest: 1, book: 3 },
  features: { ask: 'ask', prototype: 'studio', ticket: 'studio', pass: 'studio', passRequest: 'studio',
    request: 'forms', verify: 'forms', topic: 'forms', fullAccess: 'forms', unlock: 'forms', brief: 'forms', quote: 'forms', slots: 'forms', book: 'forms' },
  // Polling a design already started is cheap and has its own limit, so it is not counted or paused.
  uncounted: { prototypeStatus: true },
}
const SERVICE_FEATURES = ['ask', 'studio', 'forms']

function capacity_(action) {
  const feature = CAPACITY.features[action]
  if (feature && servicePaused_()[feature]) return 'paused'
  if (CAPACITY.uncounted[action]) return ''
  const minute = Math.floor(Date.now() / 60000)
  if (!rateLimit_(`cap:m:${minute}`, CAPACITY.perMinute, 120) || !rateLimit_(`cap:h:${Math.floor(minute / 60)}`, CAPACITY.perHour, 7200)) return 'busy'
  const mails = CAPACITY.mails[action]
  if (mails && MailApp.getRemainingDailyQuota() < CAPACITY.mailReserve + mails) return 'busy'
  return ''
}

function servicePaused_() {
  let saved = {}
  try { saved = JSON.parse(PropertiesService.getScriptProperties().getProperty('SERVICE_PAUSE') || '{}') } catch (e) { saved = {} }
  const out = {}
  SERVICE_FEATURES.forEach((f) => { out[f] = saved[f] === true })
  return out
}

// Counts soft notices per day so staging can show when visitors are being turned away.
function capacityNote_(kind) {
  try {
    const day = Utilities.formatDate(new Date(), 'UTC', 'yyyyMMdd')
    const cache = CacheService.getScriptCache()
    const key = `cap:n:${day}:${kind}`
    cache.put(key, String(Number(cache.get(key) || 0) + 1), 86400)
  } catch (e) { /* counting is best effort */ }
}

function serviceStatus_() {
  const day = Utilities.formatDate(new Date(), 'UTC', 'yyyyMMdd')
  const cache = CacheService.getScriptCache()
  return {
    paused: servicePaused_(),
    mailLeft: MailApp.getRemainingDailyQuota(),
    mailReserve: CAPACITY.mailReserve,
    busyToday: Number(cache.get(`cap:n:${day}:busy`) || 0),
    pausedToday: Number(cache.get(`cap:n:${day}:paused`) || 0),
  }
}

function adminSetServicePause(feature, paused) {
  assertAdmin_()
  if (SERVICE_FEATURES.indexOf(feature) < 0) throw new Error('Unknown feature.')
  const next = servicePaused_()
  next[feature] = Boolean(paused)
  PropertiesService.getScriptProperties().setProperty('SERVICE_PAUSE', JSON.stringify(next))
  return serviceStatus_()
}

function setupAdmin() {
  requestsSheet_()
  topicsSheet_()
  MailApp.getRemainingDailyQuota()
  Logger.log('Access_Requests and Topic_Requests tabs ready. Console admin: %s', Session.getEffectiveUser().getEmail())
  Logger.log('Drive scan: %s', JSON.stringify(discoverDrive_(true)))
}

/* ---------------- Console API (google.script.run) ---------------- */

function adminLoad() {
  assertAdmin_()
  let ss
  try {
    ss = SpreadsheetApp.openById(CONFIG.queueSheetId)
  } catch (e) {
    // The Editorial Queue was deleted or is unreachable: offer to rebuild it instead of failing.
    return { user: Session.getActiveUser().getEmail(), setup: recoveryStatus_(), setupError: String(e.message || e) }
  }
  try { ensureAutoTrigger_() } catch (e) { console.warn(`Auto-publish trigger: ${e.message || e}`) }
  return {
    user: Session.getActiveUser().getEmail(),
    sheetUrl: ss.getUrl(),
    drive: null,
    autoPublish: Boolean(publishKey_()),
    autoPublishMode: publishMode_(),
    richBlocks: richBlocks_(),
    ai: Boolean(PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY')),
    openai: Boolean(PropertiesService.getScriptProperties().getProperty('OPENAI_API_KEY')),
    security: securitySummary_(),
    service: serviceStatus_(),
    articles: listArticles_(),
    requests: readRequests_().map(publicRequest_),
    fullAccess: readFullAccess_().map(publicFullAccess_).reverse(),
    topics: topicsView_(),
  }
}

// Runs after the list is on screen so a slow Drive never blocks the console.
function adminScanDrive(force) {
  assertAdmin_()
  const lock = LockService.getScriptLock()
  if (!lock.tryLock(30000)) return { drive: { added: [], incomplete: [], upgraded: [], error: '' }, articles: listArticles_() }
  let drive
  try {
    drive = discoverDrive_(Boolean(force))
  } catch (e) {
    drive = { added: [], incomplete: [], upgraded: [], error: String(e.message || e) }
  } finally {
    lock.releaseLock()
  }
  return { drive, articles: listArticles_() }
}

function adminSetTopicStatus(requestId, status) {
  assertAdmin_()
  if (TOPIC_STATUS.indexOf(status) < 0) throw new Error('Unknown status.')
  const sheet = topicsSheet_()
  const ids = sheet.getRange(2, 1, Math.max(sheet.getLastRow() - 1, 1), 1).getValues().map((r) => str_(r[0]))
  const idx = ids.indexOf(str_(requestId))
  if (idx < 0) throw new Error('Topic request not found.')
  sheet.getRange(idx + 2, TOPIC_HEADERS.indexOf('status') + 1).setValue(status)
  return topicsView_()
}

function adminApproveArticle(articleId) {
  assertAdmin_()
  let { queue, row } = findArticle_(articleId)
  if (str_(row.get('syncState')).toUpperCase() === SYNC.published) {
    const assets = {}
    openTable_(CONFIG.registrySheetId, CONFIG.assetsTab, ASSET_COLS, 'assetId', []).rows.forEach((r) => { assets[str_(r.get('assetId'))] = r })
    const links = openTable_(CONFIG.registrySheetId, CONFIG.articleImagesTab, ARTICLE_IMAGE_COLS, 'articleId', []).rows
    if (buildArticle_(row, assets, links).hash === str_(row.get('syncHash'))) throw new Error('Nothing changed in Drive since the last publish.')
  }
  if (str_(row.get('syncState')).toUpperCase() !== SYNC.prOpen) {
    REVIEWS.forEach(([key]) => {
      if (!PASSED_RE.test(str_(row.get(key)))) queue.set(row, key, pickOption_(queue.options(row, key), PASSED_RE, 'PASS'))
    })
    queue.set(row, 'approval', APPROVED)
    queue.set(row, 'syncState', SYNC.blocked)
    // An explicit approval always sends, even if the content matches a previously closed PR.
    queue.set(row, 'syncHash', '')
    queue.set(row, 'error', '')
    SpreadsheetApp.flush()
    syncApprovedArticles()
    ;({ queue, row } = findArticle_(articleId))
  }
  if (str_(row.get('syncState')).toUpperCase() !== SYNC.prOpen) {
    throw new Error(str_(row.get('error')) || 'Could not prepare the article. Please try again in a minute.')
  }
  mergeArticlePr_(queue, row)
  return articleById_(articleId)
}

function adminPreview(articleId) {
  assertAdmin_()
  const { row } = findArticle_(articleId)
  const assetsTable = openTable_(CONFIG.registrySheetId, CONFIG.assetsTab, ASSET_COLS, 'assetId', [])
  const linksTable = openTable_(CONFIG.registrySheetId, CONFIG.articleImagesTab, ARTICLE_IMAGE_COLS, 'articleId', [])
  const assets = {}
  assetsTable.rows.forEach((r) => { assets[str_(r.get('assetId'))] = r })
  const built = buildArticle_(row, assets, linksTable.rows, { lenientImage: true, preview: true })
  let hero = null
  if (built.hero) {
    const a = built.hero.asset
    hero = {
      src: built.hero.image ? `data:${a.file.endsWith('.png') ? 'image/png' : a.file.endsWith('.webp') ? 'image/webp' : 'image/jpeg'};base64,${Utilities.base64Encode(built.hero.image.bytes)}` : '',
      alt: a.alt,
      caption: a.caption || null,
      credit: a.credit || '',
      sourceUrl: a.source_url || '',
    }
  }
  const images = {}
  Object.keys(built.images || {}).forEach((path) => {
    const img = built.images[path]
    const mime = img.ext === 'png' ? 'image/png' : img.ext === 'webp' ? 'image/webp' : 'image/jpeg'
    images[path] = `data:${mime};base64,${Utilities.base64Encode(img.bytes)}`
  })
  const sources = LANGS.map(([lang, col]) => {
    const id = driveId_(row.get(col))
    const info = id && fileInfo_(id)
    return info ? { lang, name: info.name, html: info.html, url: `https://drive.google.com/open?id=${id}` } : { lang, missing: true }
  })
  return { id: built.articleId, type: built.meta.type, date: built.meta.date, editions: built.editions, hero, images, sources,
    changed: str_(row.get('syncState')).toUpperCase() === SYNC.published && built.hash !== str_(row.get('syncHash')),
    imageError: [built.imageError].concat(built.warnings || []).filter(Boolean).join(' '), fixes: built.fixes }
}

function mergeArticlePr_(queue, row) {
  const m = str_(row.get('prUrl')).match(/\/pull\/(\d+)/)
  if (!m) throw new Error('Nothing to publish yet.')
  mergePr_(getToken_(), m[1])
  queue.set(row, 'syncState', SYNC.published)
  queue.set(row, 'error', '')
}

function mergePr_(token, number, options) {
  let lastError = null
  // GitHub needs a moment to compute mergeability for a brand-new pull request.
  for (let attempt = 0; attempt < 4; attempt++) {
    const pr = gh_(token, 'GET', `/pulls/${number}`)
    if (pr.merged_at) break
    if (pr.state !== 'open') throw new Error('This version was withdrawn. Approve again to send a fresh copy.')
    try {
      gh_(token, 'PUT', `/pulls/${number}/merge`, Object.assign({ merge_method: 'squash' }, options))
      lastError = null
      break
    } catch (e) {
      lastError = e
      Utilities.sleep(2500)
    }
  }
  if (lastError) throw new Error(`Publishing did not complete: ${lastError.message}`)
}

function adminRejectArticle(articleId, note) {
  assertAdmin_()
  const { queue, row } = findArticle_(articleId)
  const m = str_(row.get('prUrl')).match(/\/pull\/(\d+)/)
  if (m && str_(row.get('syncState')).toUpperCase() === SYNC.prOpen) {
    gh_(getToken_(), 'PATCH', `/pulls/${m[1]}`, { state: 'closed' })
  }
  queue.set(row, 'approval', pickOption_(queue.options(row, 'approval'), /reject/i, 'DRAFT'))
  if (str_(row.get('syncState')).toUpperCase() !== SYNC.published) queue.set(row, 'syncState', SYNC.blocked)
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd')
  const reason = cleanInput_(note, 500)
  queue.set(row, 'error', `Backlog ${stamp}${reason ? `: ${reason}` : ''}`)
  if (queue.map.notes != null) {
    const prev = str_(row.get('notes'))
    queue.set(row, 'notes', safeCell_(`${prev ? `${prev}\n` : ''}Backlog ${stamp}${reason ? `: ${reason}` : ''}`))
  }
  return articleById_(articleId)
}

/* ---------------- Live on the site ---------------- */

// What is actually in the repo (and therefore on ynk-techusa.com), matched to Editorial Queue rows.
function adminLiveArticles() {
  assertAdmin_()
  return liveView_(liveArticles_(getToken_()))
}

// Removes the article files (and images only it uses) from main; the site redeploys in about 2 minutes.
function adminTakeDown(slug, note) {
  assertAdmin_()
  slug = str_(slug)
  if (!SLUG_RE.test(slug)) throw new Error('Unknown article.')
  const lock = LockService.getScriptLock()
  if (!lock.tryLock(30000)) throw new Error('Another publish is running. Try again in a minute.')
  let live
  try {
    const token = getToken_()
    live = liveArticles_(token)
    const target = live.find((a) => a.slug === slug)
    if (!target) throw new Error('This article is no longer on the site.')

    const root = CONFIG.contentRoot
    const paths = ghList_(token, `${root}/articles/${slug}`).filter((f) => f.type === 'file').map((f) => f.path)
    const editions = ghRawAll_(token, ['fr', 'es'].map((l) => `${root}/articles/${slug}/${l}.json`)).concat([target.en])
    const images = {}
    editions.forEach((ed) => ((ed && ed.blocks) || []).forEach((b) => {
      if (b.type === 'img' && /^images\/[\w.-]+$/.test(str_(b.src))) images[`${root}/${b.src}`] = true
    }))
    const hero = target.heroAssetId
    if (hero && !live.some((a) => a.slug !== slug && a.heroAssetId === hero)) {
      ghList_(token, `${root}/assets`).filter((f) => f.name === `${hero}.json`).forEach((f) => paths.push(f.path))
      ghList_(token, `${root}/images`).filter((f) => f.name.replace(/\.[^.]+$/, '') === hero).forEach((f) => { images[f.path] = true })
    }
    Object.keys(images).forEach((p) => paths.push(p))
    if (!paths.length) throw new Error('No files found for this article.')

    removeFromSite_(token, paths, `Intelligence: take down ${slug}`)
    const reason = cleanInput_(note, 500)

    const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd')
    const entry = `Backlog ${stamp}: Taken down from the site${reason ? `. ${reason}` : ''}`
    const queue = openTable_(CONFIG.queueSheetId, CONFIG.queueTab, QUEUE_COLS, 'articleId', ['syncState', 'prUrl', 'syncHash', 'error'])
    const row = queue.rows.find((r) => (target.articleId && str_(r.get('articleId')) === target.articleId) || str_(r.get('slug')) === slug)
    if (row) {
      const open = str_(row.get('prUrl')).match(/\/pull\/(\d+)/)
      if (open && str_(row.get('syncState')).toUpperCase() === SYNC.prOpen) {
        try { gh_(token, 'PATCH', `/pulls/${open[1]}`, { state: 'closed' }) } catch (e) { console.warn(e) }
      }
      queue.set(row, 'approval', pickOption_(queue.options(row, 'approval'), /reject/i, 'DRAFT'))
      queue.set(row, 'syncState', SYNC.blocked)
      queue.set(row, 'syncHash', '')
      queue.set(row, 'error', entry)
      if (queue.map.notes != null) {
        const prev = str_(row.get('notes'))
        queue.set(row, 'notes', safeCell_(`${prev ? `${prev}\n` : ''}${entry}`))
      }
    }
    live = live.filter((a) => a.slug !== slug)
  } finally {
    lock.releaseLock()
  }
  return { live: liveView_(live), articles: listArticles_() }
}

function liveArticles_(token) {
  const root = `${CONFIG.contentRoot}/articles`
  const dirs = ghList_(token, root).filter((f) => f.type === 'dir')
  const bodies = ghRawAll_(token, [].concat.apply([], dirs.map((d) => [`${root}/${d.name}/meta.json`, `${root}/${d.name}/en.json`])))
  return dirs.map((d, i) => {
    const meta = bodies[i * 2] || {}
    const en = bodies[i * 2 + 1]
    return { slug: d.name, articleId: str_(meta.article_id), title: str_(en && en.title) || d.name, date: str_(meta.date),
      type: str_(meta.type), heroAssetId: str_(meta.hero_asset_id), datasets: Array.isArray(meta.datasets) ? meta.datasets : [], en }
  })
}

function liveView_(live) {
  const queue = openTable_(CONFIG.queueSheetId, CONFIG.queueTab, QUEUE_COLS, 'articleId', [])
  const rowFor = (a) => queue.rows.find((r) => (a.articleId && str_(r.get('articleId')) === a.articleId) || str_(r.get('slug')) === a.slug)
  const slugs = {}
  const items = live.map((a) => {
    slugs[a.slug] = true
    const row = rowFor(a)
    const auto = row ? (str_(row.get('notes')).match(/Auto-published (\d{4}-\d{2}-\d{2})/g) || []).pop() : ''
    return { slug: a.slug, title: a.title, date: a.date, type: a.type === 'study' ? 'Study' : 'Article',
      url: `${ADMIN.siteUrl}/latest/${a.slug}`, queueId: row ? str_(row.get('articleId')) : '',
      autoPublished: auto ? auto.slice(-10) : '' }
  }).sort((a, b) => b.date.localeCompare(a.date))
  // Rows the queue calls published that are not in the repo (taken down by hand, or never merged).
  const missing = queue.rows
    .filter((r) => str_(r.get('syncState')).toUpperCase() === SYNC.published && !slugs[str_(r.get('slug'))])
    .map((r) => str_(r.get('titleEn')) || str_(r.get('slug')))
  // Merged is not live: GitHub Pages deploys a minute or two after the merge. Ask the site itself.
  try {
    const res = UrlFetchApp.fetchAll(items.map((a) => ({ url: `${ADMIN.siteUrl}/intelligence/articles/${a.slug}/meta.json`, muteHttpExceptions: true, followRedirects: true })))
    res.forEach((r, i) => { items[i].deployed = r.getResponseCode() === 200 })
  } catch (e) {
    items.forEach((a) => { a.deployed = null })
  }
  return { items, missing }
}

// Deletes files from main through a takedown pull request and merges it; the site redeploys in about 2 minutes.
// The pull request is public, so it says only what was removed: no names, emails or reasons (those stay in Staging).
function removeFromSite_(token, paths, message) {
  const baseSha = gh_(token, 'GET', `/git/ref/heads/${CONFIG.baseBranch}`).object.sha
  const baseTree = gh_(token, 'GET', `/git/commits/${baseSha}`).tree.sha
  const tree = paths.map((path) => ({ path, mode: '100644', type: 'blob', sha: null }))
  const treeSha = gh_(token, 'POST', '/git/trees', { base_tree: baseTree, tree }).sha
  const commitSha = gh_(token, 'POST', '/git/commits', { message, tree: treeSha, parents: [baseSha] }).sha
  const branch = `intelligence/takedown-${Utilities.formatDate(new Date(), 'UTC', 'yyyyMMdd-HHmmss')}`
  gh_(token, 'POST', '/git/refs', { ref: `refs/heads/${branch}`, sha: commitSha })
  const pr = gh_(token, 'POST', '/pulls', { title: message, head: branch, base: CONFIG.baseBranch, body: 'Taken down from YNK Staging.' })
  mergePr_(token, pr.number)
}

/* ---------------- Other site content: release notes, Scenario Lab models, datasets ---------------- */

// Everything under the content root that is not an article. Listed in Published so any of it can be taken down.
const OTHER_KINDS = {
  release: { label: 'Release notes', dir: 'releases' },
  model: { label: 'Scenario Lab model', dir: 'models' },
  dataset: { label: 'Dataset', dir: 'datasets' },
}
const OTHER_ID_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,80}$/

function liveOther_(token, articles) {
  const root = CONFIG.contentRoot
  const jsonFiles = (dir) => ghList_(token, `${root}/${dir}`).filter((f) => f.type === 'file' && /\.json$/.test(f.name))
  const releases = jsonFiles('releases')
  const models = jsonFiles('models')
  const datasets = ghList_(token, `${root}/datasets`).filter((f) => f.type === 'dir')
  const bodies = ghRawAll_(token, [].concat(releases.map((f) => f.path), models.map((f) => f.path), datasets.map((d) => `${d.path}/dataset.json`)))
  const en = (o, fallback) => str_(o && (o.en || '')) || fallback
  let i = 0
  const items = []
  releases.forEach((f) => {
    const b = bodies[i++] || {}
    const id = f.name.replace(/\.json$/, '')
    items.push({ kind: 'release', id, title: en(b.title, id), date: str_(b.published), url: `${ADMIN.siteUrl}/engineering?week=${id}`,
      check: `${ADMIN.siteUrl}/intelligence/releases/${f.name}`, paths: [f.path], usedBy: [] })
  })
  const modelBodies = []
  models.forEach((f) => {
    const b = bodies[i++] || {}
    const id = f.name.replace(/\.json$/, '')
    modelBodies.push(b)
    items.push({ kind: 'model', id, title: en(b.title, id), date: str_(b.date), url: `${ADMIN.siteUrl}/lab/${id}`,
      check: `${ADMIN.siteUrl}/intelligence/models/${f.name}`, paths: [f.path], usedBy: [] })
  })
  datasets.forEach((d) => {
    const b = bodies[i++] || {}
    const id = d.name
    // A dataset still used by a live article or model cannot go: the site build would reject the broken reference.
    const usedBy = []
    ;(articles || []).forEach((a) => {
      const blocks = (a.en && a.en.blocks) || []
      if ((a.datasets || []).indexOf(id) >= 0 || blocks.some((blk) => blk && blk.dataset_id === id)) usedBy.push(`Article: ${a.title}`)
    })
    modelBodies.forEach((m) => {
      const inputs = Array.isArray(m.inputs) ? m.inputs : []
      const links = (m.links && Array.isArray(m.links.datasets)) ? m.links.datasets : []
      if (links.indexOf(id) >= 0 || inputs.some((inp) => inp && inp.dataset_id === id)) usedBy.push(`Scenario Lab model: ${en(m.title, str_(m.model_id))}`)
    })
    items.push({ kind: 'dataset', id, title: en(b.title, id), date: str_(b.date), url: `${ADMIN.siteUrl}/data/${id}`,
      check: `${ADMIN.siteUrl}/intelligence/datasets/${id}/dataset.json`, paths: null, dir: d.path, usedBy })
  })
  return items
}

function otherView_(items) {
  const view = items.map((it) => ({ kind: it.kind, label: OTHER_KINDS[it.kind].label, id: it.id, title: it.title, date: it.date,
    url: it.url, usedBy: it.usedBy, deployed: null }))
  try {
    const res = UrlFetchApp.fetchAll(items.map((it) => ({ url: it.check, muteHttpExceptions: true, followRedirects: true })))
    res.forEach((r, n) => { view[n].deployed = r.getResponseCode() === 200 })
  } catch (e) {
    console.warn(e)
  }
  return view
}

function adminLiveOther() {
  assertAdmin_()
  const token = getToken_()
  return otherView_(liveOther_(token, liveArticles_(token)))
}

function adminTakeDownOther(kind, id) {
  assertAdmin_()
  kind = str_(kind)
  id = str_(id)
  if (!OTHER_KINDS[kind] || !OTHER_ID_RE.test(id)) throw new Error('Unknown item.')
  const lock = LockService.getScriptLock()
  if (!lock.tryLock(30000)) throw new Error('Another publish is running. Try again in a minute.')
  try {
    const token = getToken_()
    const articles = liveArticles_(token)
    let items = liveOther_(token, articles)
    const target = items.find((it) => it.kind === kind && it.id === id)
    if (!target) throw new Error('This item is no longer on the site.')
    if (target.usedBy.length) throw new Error(`Still used by ${target.usedBy.join('; ')}. Take that down first.`)
    const paths = target.paths || ghList_(token, target.dir).filter((f) => f.type === 'file').map((f) => f.path)
    if (!paths.length) throw new Error('No files found for this item.')
    removeFromSite_(token, paths, `Intelligence: take down ${OTHER_KINDS[kind].label.toLowerCase()} ${id}`)
    items = items.filter((it) => it !== target)
    return otherView_(items)
  } finally {
    lock.releaseLock()
  }
}

function ghList_(token, path) {
  try {
    const list = gh_(token, 'GET', `/contents/${path}?ref=${CONFIG.baseBranch}`)
    return Array.isArray(list) ? list : []
  } catch (e) {
    if (/\(404\)/.test(String(e.message))) return []
    throw e
  }
}

function ghRawAll_(token, paths) {
  if (!paths.length) return []
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github.raw+json', 'X-GitHub-Api-Version': '2022-11-28' }
  return UrlFetchApp.fetchAll(paths.map((p) => ({
    url: `https://api.github.com/repos/${CONFIG.owner}/${CONFIG.repo}/contents/${p}?ref=${CONFIG.baseBranch}`, headers, muteHttpExceptions: true,
  }))).map((res) => {
    if (res.getResponseCode() !== 200) return null
    try { return JSON.parse(res.getContentText('UTF-8').replace(/^\uFEFF/, '')) } catch (e) { return null }
  })
}

/* ---------------- Operations Registry ---------------- */

// Columns are read from each tab's header row, so ChatGPT can add or rename columns without code changes.
const OPS_SELECT_RE = /status|approval|decision|stage|state|priority|qualification|verdict/i
const OPS_TEXT_RE = /note|comment|next.?step|blocker|owner|due/i
const OPS_DONE_RE = /^(done|complete|completed|closed|archived|rejected|cancell?ed|published|resolved|declined|shipped|dropped|won't do|wont do)$/i

function adminOpsLoad() {
  assertAdmin_()
  const ss = SpreadsheetApp.openById(ADMIN.opsSheetId)
  return { url: ss.getUrl(), tabs: ADMIN.opsTabs.map(([name, label]) => opsTab_(ss, name, label)) }
}

function adminOpsUpdate(tabName, rowNumber, col, value, rowKey) {
  assertAdmin_()
  const tab = ADMIN.opsTabs.find(([name]) => name === tabName)
  if (!tab) throw new Error('Unknown list.')
  const ss = SpreadsheetApp.openById(ADMIN.opsSheetId)
  const view = opsTab_(ss, tab[0], tab[1])
  const field = view.fields.find((f) => f.col === col)
  if (!field || !field.edit) throw new Error('This column cannot be changed here.')
  const row = view.rows.find((r) => r.r === rowNumber)
  // Rows can move if someone sorts or inserts in the sheet; refuse instead of editing the wrong item.
  if (!row || row.cells.join('\u0001') !== str_(rowKey)) throw new Error('This item changed in the sheet. Refresh and try again.')
  const text = field.edit === 'select' ? cleanInput_(value, 120) : cleanInput_(value, 2000)
  if (field.edit === 'select' && field.options.length && field.options.indexOf(text) < 0) throw new Error('Pick one of the listed values.')
  if (field.status) opsGate_(tab[0], view, row, text)
  ss.getSheetByName(tab[0]).getRange(rowNumber, col + 1).setValue(safeCell_(text))
  SpreadsheetApp.flush()
  return opsTab_(ss, tab[0], tab[1])
}

// Opportunities and prototypes only advance with evidence that YNK adds value beyond existing solutions.
const OPS_GATES = {
  Opportunity_Registry: [
    [/incumbent|existing.?solution|current.?solution|alternative|competitor|comparison/i, 'comparison with existing solutions'],
    [/measur|metric|kpi|acceptance|success.?criteria|baseline/i, 'measurement plan'],
  ],
  Prototype_Tasks: [
    [/incumbent|existing.?solution|current.?solution|alternative|competitor|comparison/i, 'comparison with existing solutions'],
    [/measur|metric|kpi|acceptance|success.?criteria|baseline/i, 'measurement plan'],
  ],
}
const OPS_ADVANCE_RE = /approv|qualif|authori|\bgo\b|build|in.?progress|active|accept|select|green.?lit|start/i
const OPS_NOT_ADVANCE_RE = /pending|propos|candidate|need|await|draft|hold|reject|declin|block|\bnot\b|\bun/i
const OPS_EMPTY_RE = /^(|-|n\/?a|tbd|tbc|todo|pending|none|\?)$/i

function opsGate_(tabName, view, row, next) {
  const gates = OPS_GATES[tabName]
  if (!gates || !OPS_ADVANCE_RE.test(next) || OPS_NOT_ADVANCE_RE.test(next) || OPS_DONE_RE.test(next)) return
  const missing = []
  gates.forEach(([re, label]) => {
    const cols = view.fields.filter((f) => !f.status && re.test(f.name))
    if (!cols.length) missing.push(`${label} (add a column for it in ${tabName})`)
    else if (!cols.some((f) => !OPS_EMPTY_RE.test(row.cells[f.col]))) missing.push(label)
  })
  if (missing.length) throw new Error(`Before moving this to "${next}", fill in: ${missing.join('; ')}.`)
}

function opsTab_(ss, name, label) {
  const sheet = ss.getSheetByName(name)
  const out = { name, label, gid: sheet ? sheet.getSheetId() : null, missing: !sheet, fields: [], rows: [], readOnly: /log/i.test(name) }
  if (!sheet || sheet.getLastRow() < 1 || sheet.getLastColumn() < 1) return out
  const values = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getDisplayValues()
  let headerIdx = values.slice(0, 5).findIndex((r) => r.filter((c) => str_(c)).length >= 2)
  if (headerIdx < 0) headerIdx = 0
  const headers = values[headerIdx].map(str_)
  out.rows = values.slice(headerIdx + 1)
    .map((cells, i) => ({ r: headerIdx + 2 + i, cells: cells.map(str_) }))
    .filter((row) => row.cells.some(Boolean))
  out.fields = headers.map((h, col) => {
    const field = { col, name: h, label: h.replace(/[_-]+/g, ' ').replace(/\s*\(.*?\)\s*/g, ' ').trim() }
    if (!h || out.readOnly) return field
    if (OPS_SELECT_RE.test(h)) {
      const rule = out.rows.length ? sheet.getRange(out.rows[0].r, col + 1).getDataValidation() : null
      const listed = rule && rule.getCriteriaType() === SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST ? rule.getCriteriaValues()[0].map(String) : []
      const seen = out.rows.map((row) => row.cells[col]).filter(Boolean)
      field.edit = 'select'
      // A dropdown in the sheet is the source of truth; otherwise offer the values already used.
      field.options = listed.length ? listed : seen.filter((v, i) => seen.indexOf(v) === i)
      field.status = true
    } else if (OPS_TEXT_RE.test(h)) {
      field.edit = 'text'
    }
    return field
  }).filter((f) => f.name)
  const statusCols = out.fields.filter((f) => f.status).map((f) => f.col)
  out.rows.forEach((row) => { row.done = statusCols.some((c) => OPS_DONE_RE.test(row.cells[c])) })
  return out
}

/* ---------------- Auto-publish (keyword) ---------------- */

// The keyword lives in Script Properties (AUTO_PUBLISH_KEY), never in this public repo.
// AUTO_PUBLISH_MODE in Script Properties: 'all' publishes every complete EN/FR/ES HTML trio without review
// (after the automatic safety checks below); anything else falls back to the keyword (meta tag) rule.

function publishMode_() {
  const mode = str_(PropertiesService.getScriptProperties().getProperty('AUTO_PUBLISH_MODE'))
  if (mode === 'all') return 'all'
  return publishKey_() ? 'key' : ''
}

// Turns 'all' on or off. Off keeps the keyword rule if a keyword is set.
function adminSetAutoPublishMode(mode) {
  assertAdmin_()
  const props = PropertiesService.getScriptProperties()
  if (mode === 'all') {
    props.setProperty('AUTO_PUBLISH_MODE', 'all')
    ensureAutoTrigger_()
  } else {
    props.deleteProperty('AUTO_PUBLISH_MODE')
  }
  return publishMode_()
}

// Without a human reviewer these checks stand in for one: anything they flag waits in To review.
const AUTO_HOLD_RE = /\b(requires? (an? )?(editorial|legal|source|fact)[\w ,]{0,30}review|before publication|do not publish|not for publication|editor'?s note|internal note|note to (the )?editor|placeholder|lorem ipsum|\[insert[^\]]*\])/i
// Upper case only, so Spanish "todo" is not flagged.
const AUTO_MARKER_RE = /\b(TODO|TBD|TKTK|FIXME)\b/
const AUTO_TEST_SLUG_RE = /(^|-)(test|draft|sample|demo|tmp)(-|$)/

function autoPublishProblems_(built) {
  const problems = []
  if (AUTO_TEST_SLUG_RE.test(built.slug)) problems.push(`slug "${built.slug}" looks like a test or draft`)
  Object.keys(built.editions || {}).forEach((lang) => {
    const ed = built.editions[lang]
    const texts = [ed.title, ed.summary].concat((ed.blocks || []).map((b) =>
      b.type === 'ul' || b.type === 'ol' ? b.items.map((i) => (typeof i === 'string' ? i : i.text)).join(' ')
        : b.type === 'table' ? b.rows.map((r) => r.join(' ')).join(' ') : b.text || b.caption || ''))
    const hit = texts.map((t) => String(t || '').match(AUTO_HOLD_RE) || String(t || '').match(AUTO_MARKER_RE)).find(Boolean)
    if (hit) problems.push(`${lang.toUpperCase()} contains what looks like an editorial note ("${hit[0]}")`)
  })
  return problems
}

// Interactive charts and claim callouts from Drive HTML. Turn on only once the site renders them.
function adminSetRichBlocks(on) {
  assertAdmin_()
  const props = PropertiesService.getScriptProperties()
  if (on) props.setProperty('RICH_BLOCKS', 'on')
  else props.deleteProperty('RICH_BLOCKS')
  return richBlocks_()
}

function publishKey_() {
  const key = str_(PropertiesService.getScriptProperties().getProperty('AUTO_PUBLISH_KEY'))
  return key.length >= 4 ? key : ''
}

function stripPublishKey_(html) {
  const key = publishKey_()
  return key ? html.split(key).join('') : html
}

// Only <meta name="ynk-publish" content="KEY"> counts as authorization, never the key in body text.
function hasPublishMeta_(html, key) {
  const head = (html.match(/<head[^>]*>([\s\S]*?)<\/head>/i) || [])[1] || ''
  return (head.match(/<meta\b[^>]*>/gi) || []).some((tag) => attr_(tag, 'name').toLowerCase() === 'ynk-publish' && attr_(tag, 'content') === key)
}

// Empty key turns auto-publish off.
function adminSetPublishKey(key) {
  assertAdmin_()
  const value = str_(key)
  const props = PropertiesService.getScriptProperties()
  if (!value) {
    props.deleteProperty('AUTO_PUBLISH_KEY')
    return false
  }
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(value)) throw new Error('Use 4 to 64 letters, numbers, dashes or underscores.')
  props.setProperty('AUTO_PUBLISH_KEY', value)
  ensureAutoTrigger_()
  return true
}

function ensureAutoTrigger_() {
  // Triggers belong to whoever creates them; only the owner's runs as the owner.
  if ((Session.getActiveUser().getEmail() || '').toLowerCase() !== (Session.getEffectiveUser().getEmail() || '').toLowerCase()) return
  if (ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === 'autoPublish')) return
  ScriptApp.newTrigger('autoPublish').timeBased().everyMinutes(15).create()
}

// Every 15 minutes: scan Drive, then publish HTML items whose files (or queue notes) contain the keyword.
// Items in the Backlog (sent back or taken down) are never auto-published.
function autoPublish() {
  if (Session.getActiveUser().getEmail() && !isAdmin_()) throw new Error('Not authorized.')
  const lock = LockService.getScriptLock()
  if (!lock.tryLock(10000)) return
  try { discoverDrive_(true) } finally { lock.releaseLock() }
  const mode = publishMode_()
  if (!mode) return
  const key = publishKey_()
  const held = []
  let assets = null
  let links = null

  let queue = openTable_(CONFIG.queueSheetId, CONFIG.queueTab, QUEUE_COLS, 'articleId', ['syncState', 'prUrl', 'syncHash', 'error'])
  const flagged = {}
  queue.rows.forEach((row) => {
    if (/REJECT/i.test(str_(row.get('approval'))) || /^(Rejected|Backlog) /.test(str_(row.get('error')))) return
    const texts = LANGS.map(([, col]) => {
      const id = driveId_(row.get(col))
      try {
        const file = id && DriveApp.getFileById(id)
        return file && isHtmlFile_(file) ? file.getBlob().getDataAsString('UTF-8') : null
      } catch (e) {
        return null
      }
    })
    if (texts.some((t) => t == null)) return
    if (mode === 'key' && !texts.every((t) => hasPublishMeta_(t, key))) return
    const sync = str_(row.get('syncState')).toUpperCase()
    if (sync !== SYNC.published && sync !== SYNC.prOpen) {
      // Only new or changed items are checked; live ones stay live until taken down.
      try {
        if (!assets) {
          assets = {}
          openTable_(CONFIG.registrySheetId, CONFIG.assetsTab, ASSET_COLS, 'assetId', []).rows.forEach((r) => { assets[str_(r.get('assetId'))] = r })
          links = openTable_(CONFIG.registrySheetId, CONFIG.articleImagesTab, ARTICLE_IMAGE_COLS, 'articleId', []).rows
        }
        const problems = autoPublishProblems_(buildArticle_(row, assets, links))
        if (problems.length) {
          held.push(`${str_(row.get('titleEn')) || str_(row.get('slug'))}: held for review, ${problems.join('; ')}`)
          setIfChanged_(queue, row, 'error', `Held from auto-publish: ${problems.join('; ')}`.slice(0, 480))
          return
        }
      } catch (e) {
        held.push(`${str_(row.get('titleEn')) || str_(row.get('slug'))}: ${e.message || e}`)
        return
      }
    }
    flagged[str_(row.get('articleId'))] = true
    if (sync === SYNC.published || sync === SYNC.prOpen) return
    REVIEWS.forEach(([k]) => {
      if (!PASSED_RE.test(str_(row.get(k)))) queue.set(row, k, pickOption_(queue.options(row, k), PASSED_RE, 'PASS'))
    })
    queue.set(row, 'approval', APPROVED)
    queue.set(row, 'syncState', SYNC.blocked)
    queue.set(row, 'syncHash', '')
    queue.set(row, 'error', '')
  })
  if (!Object.keys(flagged).length && !held.length) return
  SpreadsheetApp.flush()
  // Opens one pull request for every approved item with new content (flagged ones included).
  syncApprovedArticles()

  const props = PropertiesService.getScriptProperties()
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd')
  const published = []
  const problems = held.slice()
  queue = openTable_(CONFIG.queueSheetId, CONFIG.queueTab, QUEUE_COLS, 'articleId', ['syncState', 'prUrl', 'syncHash', 'error'])
  queue.rows.forEach((row) => {
    const id = str_(row.get('articleId'))
    if (!flagged[id] || str_(row.get('syncState')).toUpperCase() !== SYNC.prOpen) return
    const title = str_(row.get('titleEn')) || str_(row.get('slug'))
    try {
      mergeArticlePr_(queue, row)
      published.push({ title, url: `${ADMIN.siteUrl}/latest/${str_(row.get('slug'))}` })
      if (queue.map.notes != null) {
        const prev = str_(row.get('notes'))
        queue.set(row, 'notes', safeCell_(`${prev ? `${prev}\n` : ''}Auto-published ${today}`))
      }
    } catch (e) {
      problems.push(`${title}: ${e.message || e}`)
    }
  })
  // The same unresolved problem is reported once, not every 15 minutes.
  const signature = problems.join('|')
  const repeated = signature === (props.getProperty('AUTO_PUBLISH_LAST_PROBLEMS') || '')
  props.setProperty('AUTO_PUBLISH_LAST_PROBLEMS', signature)

  if (published.length || (problems.length && !repeated)) {
    const html = [
      published.length ? `<p>Published automatically:</p><ul>${published.map((p) => `<li><a href="${esc_(p.url)}">${esc_(p.title)}</a></li>`).join('')}</ul>` : '',
      problems.length ? `<p>Not published:</p><ul>${problems.map((p) => `<li>${esc_(p)}</li>`).join('')}</ul>` : '',
      `<p>To remove anything: <a href="${esc_(stagingUrl_())}">YNK Staging</a>, Published, Take down.</p>`,
    ].join('')
    MailApp.sendEmail({ to: ADMIN.notifyEmail, name: 'YNK Tech USA', subject: `YNK auto-publish: ${published.length} published${problems.length ? `, ${problems.length} need attention` : ''}`, htmlBody: html })
  }
}

function adminApproveUser(requestId) {
  assertAdmin_()
  const { sheet, req } = findRequest_(requestId)
  if (req.status !== REQ.pending && req.status !== REQ.rejected) throw new Error(`Request is already ${req.status.toLowerCase()}.`)
  const code = generateCode_()
  const expires = new Date(Date.now() + ADMIN.codeDays * 864e5)
  writeRequest_(sheet, req.rowNumber, {
    status: REQ.approved,
    decided_at: new Date(),
    decided_by: Session.getActiveUser().getEmail(),
    code_hash: sha256_(normalizeCode_(code)),
    code_expires_at: expires,
  })
  sendMail_(req.email, 'Your YNK Tech access code', [
    `<p>Hello ${esc_(req.name)},</p>`,
    `<p>Your request for the <strong>${esc_(req.industry)}</strong> section has been approved.</p>`,
    `<p style="font-size:20px;font-weight:700;letter-spacing:2px;font-family:monospace">${code}</p>`,
    `<p>Enter it at <a href="${ADMIN.siteUrl}/consultants">${ADMIN.siteUrl}/consultants</a>. It is valid until ${fmtDate_(expires)}.</p>`,
    '<p>YNK Tech USA</p>',
  ].join(''))
  return { request: publicRequest_(Object.assign(req, { status: REQ.approved, code_expires_at: expires })), code }
}

function adminRejectUser(requestId, note, notify) {
  assertAdmin_()
  const { sheet, req } = findRequest_(requestId)
  const reason = cleanInput_(note, 500)
  writeRequest_(sheet, req.rowNumber, {
    status: REQ.rejected,
    decided_at: new Date(),
    decided_by: Session.getActiveUser().getEmail(),
    decision_note: reason,
    code_hash: '',
    code_expires_at: '',
  })
  if (notify) {
    sendMail_(req.email, 'Your YNK Tech access request', [
      `<p>Hello ${esc_(req.name)},</p>`,
      `<p>Thank you for your interest. We are not able to approve your request for the <strong>${esc_(req.industry)}</strong> section at this time.</p>`,
      reason ? `<p>${esc_(reason)}</p>` : '',
      `<p>You are welcome to <a href="${ADMIN.siteUrl}/start-project">start a project brief</a> and we will follow up directly.</p>`,
      '<p>YNK Tech USA</p>',
    ].join(''))
  }
  return publicRequest_(Object.assign(req, { status: REQ.rejected, decision_note: reason }))
}

function adminRevokeUser(requestId) {
  assertAdmin_()
  const { sheet, req } = findRequest_(requestId)
  writeRequest_(sheet, req.rowNumber, {
    status: REQ.revoked,
    decided_at: new Date(),
    decided_by: Session.getActiveUser().getEmail(),
    code_hash: '',
    code_expires_at: '',
  })
  return publicRequest_(Object.assign(req, { status: REQ.revoked, code_expires_at: '' }))
}

/* ---------------- Public intake ---------------- */

function intakeRequest_(b) {
  // Honeypot field filled in: pretend success so bots learn nothing.
  if (str_(b.website)) return { ok: true }
  const name = cleanInput_(b.name, 100)
  const email = cleanInput_(b.email, 200).toLowerCase()
  const company = cleanInput_(b.company, 120) || 'N/A'
  const industry = cleanInput_(b.industry, 40)
  const reason = cleanInput_(b.reason, 1000)
  if (!name || !validEmail_(email) || ADMIN.industries.indexOf(industry) < 0 || reason.length < 5) {
    return { ok: false, error: 'invalid' }
  }
  if (!rateLimit_('rq:all', 40, 3600) || !rateLimit_(`rq:${sha256_(email).slice(0, 20)}`, 3, 3600)) {
    return { ok: false, error: 'rate_limited' }
  }

  const id = `REQ-${Utilities.formatDate(new Date(), 'UTC', 'yyyyMMdd')}-${Utilities.getUuid().slice(0, 6).toUpperCase()}`
  const lock = LockService.getScriptLock()
  lock.waitLock(10000)
  try {
    requestsSheet_().appendRow([id, new Date(), name, email, company, industry, reason, REQ.pending, '', '', '', '', ''].map(safeCell_))
  } finally {
    lock.releaseLock()
  }

  sendMail_(ADMIN.notifyEmail, `New access request: ${name} (${industry})`, [
    '<p>A new access request is waiting in the YNK Tech Admin console.</p>',
    `<p><strong>${esc_(name)}</strong> &lt;${esc_(email)}&gt;<br>${esc_(company)} &middot; ${esc_(industry)}</p>`,
    `<p>${esc_(reason)}</p>`,
  ].join(''))
  sendMail_(email, 'We received your access request', [
    `<p>Thanks ${esc_(name)}.</p>`,
    `<p>We received your access request for the <strong>${esc_(industry)}</strong> section and will review it shortly.</p>`,
    '<p>YNK Tech USA</p>',
  ].join(''))
  return { ok: true }
}

/* ---------------- Project briefs and quotes (sent from the server, not from the browser) ---------------- */

const BRIEF_MAIL = {
  en: { subject: 'We received your project brief {ref}', title: 'Thank you, {name}.', text: 'Your brief is in. We will review it and reply personally, usually within 24 hours.', ref: 'Reference' },
  fr: { subject: 'Nous avons bien re\u00e7u votre brief {ref}', title: 'Merci, {name}.', text: 'Votre brief est bien arriv\u00e9. Nous l\u2019\u00e9tudions et vous r\u00e9pondons personnellement, g\u00e9n\u00e9ralement sous 24\u00a0heures.', ref: 'R\u00e9f\u00e9rence' },
  es: { subject: 'Recibimos su brief de proyecto {ref}', title: 'Gracias, {name}.', text: 'Recibimos su brief. Lo revisaremos y le responderemos personalmente, normalmente en 24 horas.', ref: 'Referencia' },
}

function mailRows_(rows) {
  return `<div style="background-color:#f9f9f9;border:1px solid #eee;border-radius:4px;padding:14px;margin:16px 0">${
    rows.map(([k, v]) => `<strong>${esc_(k)}:</strong> ${esc_(v)}<br>`).join('')}</div>`
}

function intakeBrief_(b) {
  const ref = `YNK-${Utilities.formatDate(new Date(), 'UTC', 'yyyyMMdd')}-${Utilities.getUuid().slice(0, 6).toUpperCase()}`
  if (str_(b.website)) return { ok: true, ref }
  const name = cleanInput_(b.name, 100)
  const email = cleanInput_(b.email, 200).toLowerCase()
  const tracks = (Array.isArray(b.tracks) ? b.tracks : []).slice(0, 7).map((t) => cleanInput_(t, 60)).filter(Boolean)
  const outcome = str_(b.outcome).replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, ' ').slice(0, 3000)
  const lang = BRIEF_MAIL[b.language] ? b.language : 'en'
  if (!name || !validEmail_(email) || !tracks.length || outcome.trim().length < 20) return { ok: false, error: 'invalid' }
  if (!rateLimit_('br:all', 40, 3600) || !rateLimit_(`br:${sha256_(email).slice(0, 20)}`, 3, 3600)) return { ok: false, error: 'rate_limited' }
  sendMail_(ADMIN.notifyEmail, `New Project Brief ${ref}: ${tracks.join(', ')}`, [
    '<p>A new project brief was submitted on the YNK Tech USA website.</p>',
    mailRows_([['Reference', ref], ['Name', name], ['Email', email], ['Company', cleanInput_(b.company, 120) || 'N/A'],
      ['Follow-up', cleanInput_(b.contact, 60)], ['Focus', tracks.join(', ')], ['Stage', cleanInput_(b.stage, 60)],
      ['Timeline', cleanInput_(b.timeline, 60)], ['Budget', cleanInput_(b.budget, 60)], ['Language', lang]]),
    `<p><strong>Desired outcome:</strong><br>${esc_(outcome).replace(/\n/g, '<br>')}</p>`,
  ].join(''))
  const L = BRIEF_MAIL[lang]
  sendMail_(email, L.subject.replace('{ref}', ref), [
    `<p>${esc_(L.title.replace('{name}', name))}</p>`, `<p>${esc_(L.text)}</p>`,
    `<p><strong>${esc_(L.ref)}:</strong> ${ref}</p>`, '<p>YNK Tech USA</p>',
  ].join(''))
  return { ok: true, ref }
}

function intakeQuote_(b) {
  if (str_(b.website)) return { ok: true }
  const name = cleanInput_(b.from_name, 100)
  const email = cleanInput_(b.from_email, 200).toLowerCase()
  const service = cleanInput_(b.service, 120)
  const message = str_(b.message).replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, ' ').slice(0, 4000)
  if (!name || !validEmail_(email) || !service || message.trim().length < 5) return { ok: false, error: 'invalid' }
  if (!rateLimit_('qt:all', 40, 3600) || !rateLimit_(`qt:${sha256_(email).slice(0, 20)}`, 3, 3600)) return { ok: false, error: 'rate_limited' }
  MailApp.sendEmail({
    to: ADMIN.notifyEmail,
    replyTo: email,
    name: 'YNK Tech USA',
    subject: oneLine_(`Quote request: ${service} from ${name}`),
    htmlBody: [
      '<p>A visitor requested a quote on the YNK Tech USA website. Reply to this email to answer them.</p>',
      mailRows_([['Name', name], ['Email', email], ['Phone', cleanInput_(b.phone, 40) || 'N/A'], ['Company', cleanInput_(b.company, 120) || 'N/A'],
        ['Service', service], ['Budget', cleanInput_(b.budget, 60) || 'N/A'], ['Timeline', cleanInput_(b.timeline, 60) || 'N/A']]),
      `<p><strong>Project details:</strong><br>${esc_(message).replace(/\n/g, '<br>')}</p>`,
    ].join(''),
  })
  return { ok: true }
}

function verifyCode_(b) {
  if (!rateLimit_('vf:all', 60, 600)) return { ok: false, error: 'rate_limited' }
  const code = normalizeCode_(b.code)
  if (code.length < 6 || code.length > 40) return { ok: true, valid: false }
  const hash = sha256_(code)
  const now = Date.now()
  const hit = readRequests_().find((r) => r.status === REQ.approved && r.code_hash === hash &&
    (!r.code_expires_at || new Date(r.code_expires_at).getTime() > now))
  return hit ? { ok: true, valid: true, industry: hit.industry } : { ok: true, valid: false }
}

/* ---------------- Articles ---------------- */

function listArticles_() {
  const queue = openTable_(CONFIG.queueSheetId, CONFIG.queueTab, QUEUE_COLS, 'articleId', [])
  return queue.rows.map((row) => articleView_(queue, row))
}

function articleById_(articleId) {
  const { queue, row } = findArticle_(articleId)
  return articleView_(queue, row)
}

function findArticle_(articleId) {
  const queue = openTable_(CONFIG.queueSheetId, CONFIG.queueTab, QUEUE_COLS, 'articleId', ['syncState', 'prUrl', 'syncHash', 'error'])
  const row = queue.rows.find((r) => str_(r.get('articleId')) === str_(articleId))
  if (!row) throw new Error(`Article ${articleId} was not found in the Editorial Queue.`)
  return { queue, row }
}

function articleView_(queue, row) {
  const approval = str_(row.get('approval')).toUpperCase()
  const sync = str_(row.get('syncState')).toUpperCase()
  const slug = str_(row.get('slug'))
  let stage = 'review'
  if (sync === SYNC.published) stage = 'published'
  else if (sync !== SYNC.prOpen && (/REJECT/.test(approval) || /^(Rejected|Backlog) /.test(str_(row.get('error'))))) stage = 'rejected'
  const rawType = str_(row.get('type')).toLowerCase()
  const docs = {}
  LANGS.forEach(([lang, col]) => {
    const id = driveId_(row.get(col))
    if (id) docs[lang] = `https://drive.google.com/open?id=${id}`
  })
  return {
    id: str_(row.get('articleId')),
    title: str_(row.get('titleEn')) || slug,
    type: rawType === 'study' ? 'Study' : 'Article',
    date: dayOf_(row.get('date')) || fmtDate_(row.get('date')),
    stage,
    approval,
    syncState: sync,
    reviews: REVIEWS.map(([key, name]) => ({ name: name.replace(/_review$/, '').replace(/_/g, ' '), value: str_(row.get(key)), passed: PASSED_RE.test(str_(row.get(key))) })),
    docs,
    prUrl: str_(row.get('prUrl')),
    liveUrl: stage === 'published' && slug ? `${ADMIN.siteUrl}/latest/${slug}` : '',
    error: str_(row.get('error')),
  }
}

/* ---------------- Drive discovery ---------------- */

// Pairs EN/FR/ES sources by "title - date" (across en/fr/es folders or within one folder),
// switches unpublished queue rows from Google Docs to matching HTML files,
// and adds new complete sets to the Editorial Queue as DRAFT rows.
function discoverDrive_(force) {
  const queue = openTable_(CONFIG.queueSheetId, CONFIG.queueTab, QUEUE_COLS, 'articleId', ['syncState', 'prUrl', 'syncHash', 'error', 'type'])
  const { docs, errors } = scanDrive_(force)
  const byId = {}
  docs.forEach((d) => { byId[d.id] = d })
  const info = (id) => (id in byId ? byId[id] : (byId[id] = fileInfo_(id)))

  const knownSlugs = {}
  const entries = queue.rows.map((row) => {
    knownSlugs[str_(row.get('slug'))] = true
    const ids = {}
    LANGS.forEach(([, col]) => { ids[col] = driveId_(row.get(col)) })
    return { row, ids, published: str_(row.get('syncState')).toUpperCase() === SYNC.published }
  })
  const claimed = () => {
    const out = {}
    entries.forEach((e) => LANGS.forEach(([, col]) => { if (e.ids[col]) out[e.ids[col]] = true }))
    return out
  }
  const upgradedRows = new Map()
  const retired = {}
  const useFile = (e, col, file) => {
    if (e.ids[col] === file.id) return
    if (e.ids[col]) retired[e.ids[col]] = true
    queue.set(e.row, col, file.id)
    e.ids[col] = file.id
    upgradedRows.set(e, true)
  }

  // Rows still pointing at Google Docs (published ones too) pick up the HTML file with the same title and date in that language.
  const used = claimed()
  entries.forEach((e) => {
    const keys = [normKey_(e.row.get('titleEn')), normKey_(e.row.get('slug'))]
    LANGS.forEach(([, col]) => {
      const id = e.ids[col]
      if (!id) return
      const d = info(id)
      if (d) keys.push(d.key)
    })
    const rowDate = dayOf_(e.row.get('date'))
    LANGS.forEach(([lang, col]) => {
      const cur = e.ids[col] && info(e.ids[col])
      if (cur && cur.html) return
      const hit = docs
        .filter((d) => d.html && d.lang === lang && !used[d.id] && keys.some((k) => sameKey_(k, d.key)) && closeDays_(d.date, rowDate))
        .sort((a, b) => b.updated - a.updated)[0]
      if (hit) { useFile(e, col, hit); used[hit.id] = true }
    })
  })

  const groups = {}
  docs.forEach((d) => {
    if (!d.lang) return
    const key = `${d.series.join('/')}::${d.parts.base.toLowerCase()}`
    const g = groups[key] || (groups[key] = { series: d.series, title: d.parts.title, date: d.parts.date, docs: {}, all: [] })
    g.all.push(d)
    // HTML wins over a Google Doc for the same language.
    if (!g.docs[d.lang] || (d.html && !g.docs[d.lang].html)) g.docs[d.lang] = d
  })

  const sheet = SpreadsheetApp.openById(CONFIG.queueSheetId).getSheetByName(CONFIG.queueTab)
  const width = sheet.getLastColumn()
  const draft = queue.rows.length ? pickOption_(queue.options(queue.rows[0], 'approval'), /draft/i, 'DRAFT') : 'DRAFT'
  const added = []
  const incomplete = []

  Object.keys(groups).forEach((key) => {
    const g = groups[key]
    // New items come from HTML sets only; Google Docs are no longer a source.
    if (!Object.keys(g.docs).some((l) => g.docs[l].html)) return
    const known = entries.find((e) => g.all.some((d) => LANGS.some(([, col]) => e.ids[col] === d.id)))
    if (known) {
      if (!known.row) return
      LANGS.forEach(([lang, col]) => {
        const d = g.docs[lang]
        if (d && d.html) useFile(known, col, d)
      })
      return
    }
    const knownDocs = claimed()
    if (Object.keys(g.docs).some((l) => knownDocs[g.docs[l].id] || retired[g.docs[l].id])) return
    const missing = ['en', 'fr', 'es'].filter((l) => !g.docs[l] || !g.docs[l].html)
    const label = `${g.title}${g.date ? ` (${Utilities.formatDate(g.date, 'UTC', 'yyyy-MM-dd')})` : ''}`
    if (missing.length) {
      incomplete.push({ name: label, missing: missing.map((l) => l.toUpperCase()) })
      return
    }
    const date = g.date || new Date(g.docs.en.created)
    let slug = slugify_(g.title) || `piece-${g.docs.en.id.slice(-6).toLowerCase()}`
    if (knownSlugs[slug]) slug = `${slug}-${Utilities.formatDate(date, 'UTC', 'yyyy-MM-dd')}`.slice(0, 80)
    knownSlugs[slug] = true
    const series = g.series.join(' ')
    const inferredType = /engineer|ing[e\u00e9]nier|ingenier|\blab\b|prototyp/i.test(series) ? 'engineering'
      : /release|changelog|lanzamiento|nouveaut|version/i.test(series) ? 'release'
        : /stud|[e\u00e9]tude|estudio/i.test(series) ? 'study' : 'analysis'
    const articleId = `YNK-${Utilities.formatDate(date, 'UTC', 'yyyyMMdd')}-${g.docs.en.id.slice(-6).toUpperCase().replace(/[^A-Z0-9]/g, 'X')}`

    const values = new Array(width).fill('')
    const put = (k, v) => { if (queue.map[k] != null) values[queue.map[k]] = typeof v === 'string' ? safeCell_(v) : v }
    put('articleId', articleId)
    put('date', date)
    put('slug', slug)
    put('titleEn', g.title)
    put('docEn', g.docs.en.id)
    put('docFr', g.docs.fr.id)
    put('docEs', g.docs.es.id)
    put('approval', draft)
    put('syncState', SYNC.blocked)
    put('type', inferredType)
    sheet.appendRow(values)
    // Just added: nothing to upgrade.
    entries.push({ row: null, ids: { docEn: g.docs.en.id, docFr: g.docs.fr.id, docEs: g.docs.es.id }, published: true })
    added.push({ id: articleId, title: g.title })
  })

  const upgraded = []
  upgradedRows.forEach((_, e) => {
    resetForNewSource_(queue, e.row)
    upgraded.push({ id: str_(e.row.get('articleId')), title: str_(e.row.get('titleEn')) || str_(e.row.get('slug')) })
  })
  if (added.length || upgraded.length) {
    try { notifyReady_(added, upgraded) } catch (e) { console.warn(`Ready email: ${e.message || e}`) }
  }
  return { added, incomplete, upgraded, error: errors.join(' ') }
}

// The /dev staging link is kept out of this public repo: set STAGING_URL in Script Properties to link straight to it.
function stagingUrl_() {
  return str_(PropertiesService.getScriptProperties().getProperty('STAGING_URL')) || `${ADMIN.siteUrl}/Admin/`
}

function notifyReady_(added, upgraded) {
  const items = added.map((x) => `<li>${esc_(x.title)} <span style="color:#64748b">(new)</span></li>`)
    .concat(upgraded.map((x) => `<li>${esc_(x.title)} <span style="color:#64748b">(now reads from HTML)</span></li>`))
  const url = stagingUrl_()
  sendMail_(ADMIN.notifyEmail, `YNK Staging: ${items.length} item${items.length > 1 ? 's' : ''} ready for review`, [
    '<p>Ready for review in YNK Staging:</p>',
    `<ul>${items.join('')}</ul>`,
    `<p><a href="${esc_(url)}" style="display:inline-block;background:#29B5E8;color:#04121c;text-decoration:none;padding:10px 20px;border-radius:999px;font-weight:700">Open YNK Staging</a></p>`,
    '<p style="color:#64748b;font-size:12px">Items carrying the auto-publish keyword go live on their own; you will get a separate email.</p>',
  ].join(''))
}

const SCAN_CACHE_KEY = 'drive-scan-v1'
const DRIVE_API = 'https://www.googleapis.com/drive/v3/files'

// File listing is cached for 10 minutes; Refresh in the console forces a fresh scan.
function scanDrive_(force) {
  const cache = CacheService.getScriptCache()
  let raw = null
  if (!force) {
    const hit = cache.get(SCAN_CACHE_KEY)
    if (hit) raw = JSON.parse(hit)
  }
  if (!raw) {
    try {
      raw = listTreeApi_()
    } catch (e) {
      console.warn(`Drive API listing failed, falling back to DriveApp: ${e.message || e}`)
      raw = listTreeDriveApp_()
    }
    try { cache.put(SCAN_CACHE_KEY, JSON.stringify(raw), 600) } catch (e) { console.warn('Scan too large to cache.') }
  }
  const docs = raw.files.map((f) => {
    const folderLang = langOfFolder_(f.path[f.path.length - 1])
    const parts = splitName_(f.name.replace(/\.html?$/i, ''))
    return Object.assign({}, f, {
      parts,
      lang: folderLang || parts.lang,
      series: folderLang ? f.path.slice(0, -1) : f.path,
      key: normKey_(parts.title),
      date: parts.date ? Utilities.formatDate(parts.date, Session.getScriptTimeZone(), 'yyyy-MM-dd') : '',
    })
  })
  return { docs, errors: raw.errors }
}

// Lists the folder trees level by level, all folders of a level in parallel.
function listTreeApi_() {
  const headers = { Authorization: `Bearer ${ScriptApp.getOAuthToken()}` }
  const files = []
  const errors = []
  const seenFolders = {}
  const seenFiles = {}
  let level = []
  UrlFetchApp.fetchAll(ADMIN.driveRootIds.map((id) => ({
    url: `${DRIVE_API}/${id}?fields=id,name&supportsAllDrives=true`, headers, muteHttpExceptions: true,
  }))).forEach((res, i) => {
    const code = res.getResponseCode()
    if (code === 200) {
      const f = JSON.parse(res.getContentText())
      if (!seenFolders[f.id]) { seenFolders[f.id] = true; level.push({ id: f.id, path: [f.name] }) }
    } else if (code === 404) {
      errors.push(`Drive folder ${ADMIN.driveRootIds[i]} could not be opened with this Google account.`)
    } else {
      throw new Error(`Drive API ${code}: ${res.getContentText().slice(0, 200)}`)
    }
  })

  for (let depth = 0; level.length && depth <= 5; depth++) {
    const next = []
    let pending = level.map((folder) => ({ folder, pageToken: '' }))
    while (pending.length) {
      const batch = pending.slice(0, 40)
      pending = pending.slice(40)
      UrlFetchApp.fetchAll(batch.map((p) => ({ url: `${DRIVE_API}?${query_({
        q: `'${p.folder.id}' in parents and trashed = false`,
        fields: 'nextPageToken,files(id,name,mimeType,modifiedTime,createdTime)',
        pageSize: 1000,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
        pageToken: p.pageToken,
      })}`, headers, muteHttpExceptions: true }))).forEach((res, i) => {
        const p = batch[i]
        if (res.getResponseCode() !== 200) throw new Error(`Drive API ${res.getResponseCode()}: ${res.getContentText().slice(0, 200)}`)
        const body = JSON.parse(res.getContentText())
        ;(body.files || []).forEach((f) => {
          if (f.mimeType === 'application/vnd.google-apps.folder') {
            if (depth < 5 && !seenFolders[f.id]) { seenFolders[f.id] = true; next.push({ id: f.id, path: p.folder.path.concat(f.name) }) }
            return
          }
          const html = /html/i.test(f.mimeType) || /\.html?$/i.test(f.name)
          if ((html || f.mimeType === MimeType.GOOGLE_DOCS) && !seenFiles[f.id]) {
            seenFiles[f.id] = true
            files.push({ id: f.id, name: f.name, html, updated: Date.parse(f.modifiedTime), created: Date.parse(f.createdTime), path: p.folder.path })
          }
        })
        if (body.nextPageToken) pending.push({ folder: p.folder, pageToken: body.nextPageToken })
      })
    }
    level = next
  }
  return { files, errors }
}

function listTreeDriveApp_() {
  const files = []
  const errors = []
  const seen = {}
  ADMIN.driveRootIds.forEach((rootId) => {
    const found = []
    try {
      collectDocs_(DriveApp.getFolderById(rootId), [], 0, found)
    } catch (e) {
      errors.push(`Drive folder ${rootId} could not be opened (${e.message || e}).`)
      return
    }
    found.forEach((d) => {
      const id = d.file.getId()
      if (seen[id]) return
      seen[id] = true
      files.push({ id, name: d.file.getName(), html: d.html, updated: d.file.getLastUpdated().getTime(), created: d.file.getDateCreated().getTime(), path: d.path })
    })
  })
  return { files, errors }
}

function query_(params) {
  return Object.keys(params).filter((k) => params[k] !== '' && params[k] != null)
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`).join('&')
}

// Source file outside the scanned folders: name-based key and format only.
function fileInfo_(id) {
  try {
    const file = DriveApp.getFileById(id)
    const parts = splitName_(file.getName().replace(/\.html?$/i, ''))
    return { id, name: file.getName(), html: isHtmlFile_(file), key: normKey_(parts.title) }
  } catch (e) {
    return null
  }
}

// "Congo Forest Intelligence - TEST" and "congo-forest-intelligence-2026-11-13" -> "congo forest intelligence"
function normKey_(text) {
  return str_(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\.html?$/, '')
    .replace(/\d{4}[-_. ]\d{2}[-_. ]\d{2}/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(test|draft|final|copy|copie|copia|html)\b/g, ' ')
    .replace(/\s+/g, ' ').trim()
}

function sameKey_(a, b) {
  if (!a || !b) return false
  if (a === b) return true
  return Math.min(a.length, b.length) >= 12 && (a.indexOf(b) >= 0 || b.indexOf(a) >= 0)
}

function dayOf_(value) {
  if (value instanceof Date) return Utilities.formatDate(value, sheetTz_(), 'yyyy-MM-dd')
  const m = str_(value).match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : ''
}

// One day of slack absorbs file names dated in another time zone.
function closeDays_(a, b) {
  if (!a || !b) return true
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) <= 86400000
}

// A new source makes any open pull request stale: close it so the next approval sends the new version.
// A published item goes back to review; the live page keeps the old version until it is approved again.
function resetForNewSource_(queue, row) {
  const sync = str_(row.get('syncState')).toUpperCase()
  if (sync === SYNC.published) {
    queue.set(row, 'approval', pickOption_(queue.options(row, 'approval'), /draft/i, 'DRAFT'))
    queue.set(row, 'error', 'Live on the site with the previous version. Approve to publish the HTML version.')
  }
  const m = str_(row.get('prUrl')).match(/\/pull\/(\d+)/)
  if (sync === SYNC.prOpen && m) {
    try { gh_(getToken_(), 'PATCH', `/pulls/${m[1]}`, { state: 'closed' }) } catch (e) { console.warn(e) }
  }
  queue.set(row, 'syncState', SYNC.blocked)
  queue.set(row, 'syncHash', '')
}

/* ---------------- Source files (console) ---------------- */

function adminHtmlOptions(articleId, lang) {
  assertAdmin_()
  if (!LANGS.some(([l]) => l === lang)) throw new Error('Unknown language.')
  const { row } = findArticle_(articleId)
  const keys = [normKey_(row.get('titleEn')), normKey_(row.get('slug'))]
  const { docs } = scanDrive_(false)
  return docs
    .filter((d) => d.html && (d.lang === lang || !d.lang))
    .map((d) => ({ id: d.id, name: d.name, path: d.path.join(' / '), match: keys.some((k) => sameKey_(k, d.key)), t: d.updated }))
    .sort((a, b) => (b.match - a.match) || (b.t - a.t))
    .slice(0, 40)
    .map(({ id, name, path, match }) => ({ id, name, path, match }))
}

function adminSetSource(articleId, lang, fileId) {
  assertAdmin_()
  const pair = LANGS.find(([l]) => l === lang)
  if (!pair) throw new Error('Unknown language.')
  const id = driveId_(fileId)
  if (!id) throw new Error('Not a Drive file.')
  const file = DriveApp.getFileById(id)
  if (!isHtmlFile_(file) && file.getMimeType() !== MimeType.GOOGLE_DOCS) throw new Error(`"${file.getName()}" is not an HTML file or Google Doc.`)
  const { queue, row } = findArticle_(articleId)
  queue.set(row, pair[1], id)
  resetForNewSource_(queue, row)
  return articleById_(articleId)
}

function collectDocs_(folder, path, depth, out) {
  const here = path.concat(folder.getName())
  const it = folder.getFiles()
  while (it.hasNext()) {
    const f = it.next()
    if (f.getMimeType() === MimeType.GOOGLE_DOCS) out.push({ file: f, path: here, html: false })
    else if (isHtmlFile_(f)) out.push({ file: f, path: here, html: true })
  }
  if (depth >= 5) return
  const subs = folder.getFolders()
  while (subs.hasNext()) collectDocs_(subs.next(), here, depth + 1, out)
}

const LANG_WORDS = {
  en: ['en', 'eng', 'english', 'anglais', 'ingles', 'ingl\u00e9s'],
  fr: ['fr', 'fra', 'french', 'francais', 'fran\u00e7ais', 'frances', 'franc\u00e9s'],
  es: ['es', 'esp', 'spanish', 'espanol', 'espa\u00f1ol', 'espagnol'],
}

function langOfFolder_(name) {
  const n = str_(name).toLowerCase()
  return ['en', 'fr', 'es'].find((l) => LANG_WORDS[l].indexOf(n) >= 0) || ''
}

// "RDC Presidency Strategic Intelligence - 2026-11-13 - ES" -> title, date, lang, and a language-free base key.
function splitName_(name) {
  const parts = str_(name).split(/\s+[-\u2013\u2014|_]\s+|\s*_\s*/).map((p) => p.trim()).filter(Boolean)
  let lang = ''
  let date = null
  const keep = []
  parts.forEach((p) => {
    const low = p.toLowerCase()
    const l = ['en', 'fr', 'es'].find((x) => LANG_WORDS[x].indexOf(low) >= 0)
    const dm = p.match(/^(\d{4})[-_. ](\d{2})[-_. ](\d{2})$/)
    if (l && !lang) lang = l
    else if (dm && !date) { date = new Date(`${dm[1]}-${dm[2]}-${dm[3]}T12:00:00`); keep.push(p) }
    else keep.push(p)
  })
  const title = keep.filter((p) => !/^\d{4}[-_. ]\d{2}[-_. ]\d{2}$/.test(p)).join(' - ') || str_(name)
  return { lang, date, title, base: keep.join(' - ') }
}

/* ---------------- Topic requests ---------------- */

function intakeTopic_(b) {
  if (str_(b.website)) return { ok: true }
  const topics = (Array.isArray(b.topics) ? b.topics : []).slice(0, 3).map((t) => cleanInput_(t, 80)).filter(Boolean)
  const custom = cleanInput_(b.custom, 300)
  const audience = cleanInput_(b.role, 40)
  const email = cleanInput_(b.email, 200).toLowerCase()
  const language = cleanInput_(b.language, 5)
  if (!topics.length && !custom) return { ok: false, error: 'invalid' }
  if (email && !validEmail_(email)) return { ok: false, error: 'invalid' }
  if (!rateLimit_('tp:all', 120, 3600) || (email && !rateLimit_(`tp:${sha256_(email).slice(0, 20)}`, 5, 3600))) {
    return { ok: false, error: 'rate_limited' }
  }
  const id = `TOP-${Utilities.formatDate(new Date(), 'UTC', 'yyyyMMdd')}-${Utilities.getUuid().slice(0, 6).toUpperCase()}`
  const lock = LockService.getScriptLock()
  lock.waitLock(10000)
  try {
    topicsSheet_().appendRow([id, new Date(), topics.join(' | '), custom, audience, email, language, 'NEW'].map(safeCell_))
  } finally {
    lock.releaseLock()
  }
  return { ok: true }
}

function topicsSheet_() {
  const ss = SpreadsheetApp.openById(CONFIG.queueSheetId)
  let sheet = ss.getSheetByName(ADMIN.topicsTab)
  if (!sheet) {
    sheet = ss.insertSheet(ADMIN.topicsTab)
    sheet.getRange(1, 1, 1, TOPIC_HEADERS.length).setValues([TOPIC_HEADERS]).setFontWeight('bold')
    sheet.setFrozenRows(1)
  }
  return sheet
}

function topicsView_() {
  const values = topicsSheet_().getDataRange().getValues().slice(1).filter((r) => str_(r[0]))
  const since = Date.now() - 90 * 864e5
  const counts = {}
  const suggestions = []
  values.forEach((r) => {
    const submitted = r[1] instanceof Date ? r[1] : new Date(r[1])
    const status = str_(r[7]).toUpperCase() || 'NEW'
    if (submitted.getTime() >= since) {
      str_(r[2]).split('|').map((t) => t.trim()).filter(Boolean).forEach((t) => { counts[t] = (counts[t] || 0) + 1 })
    }
    if (str_(r[3])) {
      suggestions.push({ id: str_(r[0]), submitted: fmtDate_(submitted, true), custom: str_(r[3]), topics: str_(r[2]),
        audience: str_(r[4]), email: str_(r[5]), language: str_(r[6]), status })
    }
  })
  const ranking = Object.keys(counts).map((t) => ({ topic: t, count: counts[t] })).sort((a, b) => b.count - a.count)
  return { total: values.length, ranking, suggestions: suggestions.reverse() }
}

/* ---------------- Full access requests ---------------- */

const FULL_MAIL = {
  en: { subject: 'Your full access: {title}', hello: 'Hello {name},', intro: 'Thank you for your interest in <strong>{title}</strong>.',
    message: 'Here is your private link to the complete piece.', cta: 'Open the full version', valid: 'This private link is valid until {date}. Please do not share it.',
    declineSubject: 'Your request: {title}', decline: 'Thank you for your interest in <strong>{title}</strong>. We are not able to share the full version at this time.' },
  fr: { subject: 'Votre accès complet : {title}', hello: 'Bonjour {name},', intro: 'Merci de votre intérêt pour <strong>{title}</strong>.',
    message: 'Voici votre lien privé vers la version intégrale.', cta: 'Ouvrir la version complète', valid: 'Ce lien privé est valable jusqu’au {date}. Merci de ne pas le partager.',
    declineSubject: 'Votre demande : {title}', decline: 'Merci de votre intérêt pour <strong>{title}</strong>. Nous ne sommes pas en mesure de partager la version complète pour le moment.' },
  es: { subject: 'Su acceso completo: {title}', hello: 'Hola {name}:', intro: 'Gracias por su interés en <strong>{title}</strong>.',
    message: 'Aquí tiene su enlace privado a la versión íntegra.', cta: 'Abrir la versión completa', valid: 'Este enlace privado es válido hasta el {date}. Le rogamos no compartirlo.',
    declineSubject: 'Su solicitud: {title}', decline: 'Gracias por su interés en <strong>{title}</strong>. Por el momento no podemos compartir la versión completa.' },
}

function intakeFullAccess_(b) {
  if (str_(b.website)) return { ok: true }
  const type = cleanInput_(b.type, 20)
  const itemId = cleanInput_(b.item, 80)
  const title = cleanInput_(b.title, 200)
  const path = cleanInput_(b.path, 100)
  const name = cleanInput_(b.name, 100)
  const email = cleanInput_(b.email, 200).toLowerCase()
  const org = cleanInput_(b.organization, 120)
  const purpose = cleanInput_(b.purpose, 500)
  const language = ['en', 'fr', 'es'].indexOf(b.language) >= 0 ? b.language : 'en'
  if (FULL_TYPES.indexOf(type) < 0 || !SLUG_RE.test(itemId) || !title || !FULL_PATH_RE.test(path) ||
    !name || !validEmail_(email)) {
    return { ok: false, error: 'invalid' }
  }
  if (!rateLimit_('fa:all', 60, 3600) || !rateLimit_(`fa:${sha256_(email).slice(0, 20)}`, 5, 3600)) return { ok: false, error: 'rate_limited' }

  const id = `FULL-${Utilities.formatDate(new Date(), 'UTC', 'yyyyMMdd')}-${Utilities.getUuid().slice(0, 6).toUpperCase()}`
  const lock = LockService.getScriptLock()
  lock.waitLock(10000)
  try {
    fullSheet_().appendRow([id, new Date(), type, itemId, title, path, name, email, org, purpose, language, REQ.pending, '', '', '', ''].map(safeCell_))
  } finally {
    lock.releaseLock()
  }
  sendMail_(ADMIN.notifyEmail, `Full access request: ${title}`, [
    `<p><strong>${esc_(name)}</strong> &lt;${esc_(email)}&gt;${org ? ` &middot; ${esc_(org)}` : ''} requested the full ${esc_(type)}:</p>`,
    `<p style="font-size:16px"><strong>${esc_(title)}</strong></p>`,
    purpose ? `<p>Purpose: ${esc_(purpose)}</p>` : '',
    `<p>Language: ${esc_(language.toUpperCase())}</p>`,
    `<p><a href="${esc_(stagingUrl_())}" style="display:inline-block;background:#29B5E8;color:#04121c;text-decoration:none;padding:10px 20px;border-radius:999px;font-weight:700">Review in YNK Staging</a></p>`,
  ].join(''))
  return { ok: true }
}

function adminSendFullAccess(requestId, message, extraLink, days) {
  assertAdmin_()
  const { sheet, req } = findFullAccess_(requestId)
  const link = str_(extraLink)
  if (link && !/^https:\/\/[^\s<>"']+$/i.test(link)) throw new Error('The extra link must start with https://')
  const pageLink = req.item_type === 'article' || req.item_type === 'study'
  if (!pageLink && !link) throw new Error('Add the link to share (for example a Drive link to the dataset or briefing).')
  const validDays = Math.min(Math.max(Number(days) || 30, 1), 365)
  const expires = new Date(Date.now() + validDays * 864e5)
  const L = FULL_MAIL[req.language] || FULL_MAIL.en
  const fill = (s) => s.replace('{title}', esc_(req.item_title)).replace('{name}', esc_(req.name))
    .replace('{date}', Utilities.formatDate(expires, Session.getScriptTimeZone(), 'yyyy-MM-dd'))
  const url = pageLink ? `${ADMIN.siteUrl}${req.item_path}?access=${accessToken_(req.item_id, expires.getTime())}` : link
  const note = cleanInput_(message, 2000)
  const button = (href, text) => `<p><a href="${esc_(href)}" style="display:inline-block;background:#29B5E8;color:#04121c;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:700">${text}</a></p>`
  sendMail_(req.email, L.subject.replace('{title}', req.item_title), [
    `<p>${fill(L.hello)}</p>`,
    `<p>${fill(L.intro)}</p>`,
    `<p>${note ? esc_(note) : L.message}</p>`,
    button(url, L.cta),
    pageLink && link ? `<p><a href="${esc_(link)}">${esc_(link)}</a></p>` : '',
    pageLink ? `<p style="color:#64748b;font-size:12px">${fill(L.valid)}</p>` : '',
    '<p>YNK Tech USA</p>',
  ].join(''))
  writeFullAccess_(sheet, req.rowNumber, { status: 'SENT', decided_at: new Date(), decided_by: Session.getActiveUser().getEmail(),
    note, access_expires_at: pageLink ? expires : '' })
  return publicFullAccess_(Object.assign(req, { status: 'SENT', decided_at: new Date(), note, access_expires_at: pageLink ? expires : '' }))
}

function adminDeclineFullAccess(requestId, message, notify) {
  assertAdmin_()
  const { sheet, req } = findFullAccess_(requestId)
  const note = cleanInput_(message, 1000)
  if (notify) {
    const L = FULL_MAIL[req.language] || FULL_MAIL.en
    const fill = (s) => s.replace('{title}', esc_(req.item_title)).replace('{name}', esc_(req.name))
    sendMail_(req.email, L.declineSubject.replace('{title}', req.item_title),
      [`<p>${fill(L.hello)}</p>`, `<p>${fill(L.decline)}</p>`, note ? `<p>${esc_(note)}</p>` : '', '<p>YNK Tech USA</p>'].join(''))
  }
  writeFullAccess_(sheet, req.rowNumber, { status: REQ.rejected, decided_at: new Date(), decided_by: Session.getActiveUser().getEmail(), note })
  return publicFullAccess_(Object.assign(req, { status: REQ.rejected, decided_at: new Date(), note }))
}

// Links are signed for one item and an expiry date; nothing per visitor is stored on the site.
function accessToken_(itemId, expiresMs) {
  const exp = Math.floor(expiresMs / 1000).toString(36)
  const sig = Utilities.computeHmacSha256Signature(`${itemId}|${exp}`, accessSecret_())
  return `${exp}.${Utilities.base64EncodeWebSafe(sig).replace(/=+$/, '').slice(0, 32)}`
}

function accessSecret_() {
  const props = PropertiesService.getScriptProperties()
  let secret = props.getProperty('ACCESS_SECRET')
  if (!secret) {
    secret = Utilities.getUuid() + Utilities.getUuid()
    props.setProperty('ACCESS_SECRET', secret)
  }
  return secret
}

function verifyUnlock_(b) {
  if (!rateLimit_('ul:all', 300, 600)) return { ok: false, error: 'rate_limited' }
  const itemId = str_(b.item)
  const token = str_(b.token)
  const m = token.match(/^([0-9a-z]{1,10})\.([A-Za-z0-9_-]{32})$/)
  if (!SLUG_RE.test(itemId) || !m) return { ok: true, valid: false }
  const expiresMs = parseInt(m[1], 36) * 1000
  if (!(expiresMs > Date.now())) return { ok: true, valid: false, expired: true }
  const expected = accessToken_(itemId, expiresMs)
  let diff = expected.length ^ token.length
  for (let i = 0; i < Math.min(expected.length, token.length); i++) diff |= expected.charCodeAt(i) ^ token.charCodeAt(i)
  return diff === 0 ? { ok: true, valid: true, expires: expiresMs } : { ok: true, valid: false }
}

function fullSheet_() {
  const ss = SpreadsheetApp.openById(CONFIG.queueSheetId)
  let sheet = ss.getSheetByName(FULL_TAB)
  if (!sheet) {
    sheet = ss.insertSheet(FULL_TAB)
    sheet.getRange(1, 1, 1, FULL_HEADERS.length).setValues([FULL_HEADERS]).setFontWeight('bold')
    sheet.setFrozenRows(1)
  }
  return sheet
}

function readFullAccess_() {
  const values = fullSheet_().getDataRange().getValues()
  const headers = values[0].map(str_)
  return values.slice(1).map((cells, i) => {
    const obj = { rowNumber: i + 2 }
    headers.forEach((h, c) => { obj[h] = cells[c] })
    obj.request_id = str_(obj.request_id)
    obj.status = str_(obj.status).toUpperCase() || REQ.pending
    return obj
  }).filter((r) => r.request_id)
}

function findFullAccess_(requestId) {
  const sheet = fullSheet_()
  const req = readFullAccess_().find((r) => r.request_id === str_(requestId))
  if (!req) throw new Error(`Request ${requestId} was not found.`)
  return { sheet, req }
}

function writeFullAccess_(sheet, rowNumber, fields) {
  Object.keys(fields).forEach((key) => {
    const col = FULL_HEADERS.indexOf(key)
    if (col >= 0) sheet.getRange(rowNumber, col + 1).setValue(safeCell_(fields[key]))
  })
}

function publicFullAccess_(r) {
  return {
    id: r.request_id,
    submitted: fmtDate_(r.submitted_at, true),
    type: str_(r.item_type),
    title: str_(r.item_title),
    url: `${ADMIN.siteUrl}${str_(r.item_path)}`,
    name: str_(r.name),
    email: str_(r.email),
    organization: str_(r.organization),
    purpose: str_(r.purpose),
    language: str_(r.language),
    status: r.status,
    decidedAt: fmtDate_(r.decided_at, true),
    note: str_(r.note),
    expires: fmtDate_(r.access_expires_at),
  }
}

/* ---------------- Access requests storage ---------------- */

function requestsSheet_() {
  const ss = SpreadsheetApp.openById(CONFIG.queueSheetId)
  let sheet = ss.getSheetByName(ADMIN.requestsTab)
  if (!sheet) {
    sheet = ss.insertSheet(ADMIN.requestsTab)
    sheet.getRange(1, 1, 1, REQ_HEADERS.length).setValues([REQ_HEADERS]).setFontWeight('bold')
    sheet.setFrozenRows(1)
  }
  return sheet
}

function readRequests_() {
  const values = requestsSheet_().getDataRange().getValues()
  const headers = values[0]
  return values.slice(1).map((cells, i) => {
    const obj = { rowNumber: i + 2 }
    headers.forEach((h, c) => { obj[h] = cells[c] })
    obj.status = str_(obj.status).toUpperCase()
    obj.request_id = str_(obj.request_id)
    obj.code_hash = str_(obj.code_hash)
    return obj
  }).filter((r) => r.request_id)
}

function findRequest_(requestId) {
  const sheet = requestsSheet_()
  const req = readRequests_().find((r) => r.request_id === str_(requestId))
  if (!req) throw new Error(`Request ${requestId} was not found.`)
  return { sheet, req }
}

function writeRequest_(sheet, rowNumber, fields) {
  Object.keys(fields).forEach((key) => {
    const col = REQ_HEADERS.indexOf(key)
    if (col >= 0) sheet.getRange(rowNumber, col + 1).setValue(safeCell_(fields[key]))
  })
}

function publicRequest_(r) {
  return {
    id: r.request_id,
    submitted: fmtDate_(r.submitted_at, true),
    name: str_(r.name),
    email: str_(r.email),
    company: str_(r.company),
    industry: str_(r.industry),
    reason: str_(r.reason),
    status: r.status,
    decidedAt: fmtDate_(r.decided_at, true),
    note: str_(r.decision_note),
    expires: fmtDate_(r.code_expires_at),
    expired: Boolean(r.code_expires_at) && new Date(r.code_expires_at).getTime() < Date.now(),
  }
}

/* ---------------- Helpers ---------------- */

function isAdmin_() {
  const email = (Session.getActiveUser().getEmail() || '').toLowerCase()
  if (!email) return false
  const owner = (Session.getEffectiveUser().getEmail() || '').toLowerCase()
  const extra = (PropertiesService.getScriptProperties().getProperty('ADMIN_EMAILS') || '')
    .toLowerCase().split(/[\s,]+/).filter(Boolean)
  return email === owner || extra.indexOf(email) >= 0
}

function assertAdmin_() {
  if (!isAdmin_()) throw new Error('Not authorized.')
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON)
}

function rateLimit_(key, max, seconds) {
  const cache = CacheService.getScriptCache()
  const n = Number(cache.get(key) || 0)
  if (n >= max) return false
  cache.put(key, String(n + 1), seconds)
  return true
}

function cleanInput_(value, max) {
  return str_(value).replace(/[\u0000-\u001F\u007F<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
}

// Stops user text like "=IMPORTXML(...)" from being evaluated as a formula in the sheet.
function safeCell_(value) {
  return typeof value === 'string' && /^[\s\u0000-\u001F]*[=+\-@]/.test(value) ? `'${value}` : value
}

function normalizeCode_(code) {
  return str_(code).toUpperCase().replace(/\s+/g, '').replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, '-')
}

function generateCode_() {
  // First hex pair of a v4 UUID is fully random; take one per character.
  const chars = []
  for (let i = 0; i < 8; i++) chars.push(CODE_ALPHABET[parseInt(Utilities.getUuid().slice(0, 2), 16) % CODE_ALPHABET.length])
  return `YNK-${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`
}

function pickOption_(options, re, fallback) {
  const match = options.find((o) => re.test(str_(o)))
  return match || fallback
}

function sendMail_(to, subject, html) {
  if (!validEmail_(str_(to))) return
  MailApp.sendEmail({ to: str_(to), subject: oneLine_(subject, 250), htmlBody: html, name: 'YNK Tech USA' })
}

function esc_(s) {
  return str_(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

function fmtDate_(value, withTime) {
  if (!value) return ''
  const d = value instanceof Date ? value : new Date(value)
  if (isNaN(d)) return str_(value)
  return Utilities.formatDate(d, Session.getScriptTimeZone(), withTime ? 'yyyy-MM-dd HH:mm' : 'yyyy-MM-dd')
}
