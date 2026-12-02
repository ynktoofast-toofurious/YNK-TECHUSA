const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const vm = require('node:vm')
const { createHash, randomUUID } = require('node:crypto')

const source = readFileSync(join(__dirname, '..', 'google-apps-script', 'Studio.gs'), 'utf8')
const token = 'header.payload.signature'
const clientId = 'test.apps.googleusercontent.com'

function studio(overrides = {}) {
  const cache = new Map()
  const properties = { STUDIO_GOOGLE_CLIENT_ID: clientId, STUDIO_ASSET_FOLDER_ID: 'test-folder' }
  const claims = { aud: clientId, iss: 'https://accounts.google.com', sub: '123456789', exp: Math.floor(Date.now() / 1000) + 3600, email_verified: 'true', email: 'snow@example.test' }
  const context = vm.createContext({
    console: { error() {}, warn() {} },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (key) => properties[key] || '',
      getProperties: () => ({ ...properties }),
      setProperty: (key, value) => { properties[key] = value },
      deleteProperty: (key) => { delete properties[key] },
    }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { getUuid: randomUUID },
    CacheService: { getScriptCache: () => ({ get: (key) => cache.get(key), put: (key, value) => cache.set(key, value) }) },
    UrlFetchApp: { fetch: () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify(claims) }) },
    sha256_: (value) => createHash('sha256').update(value).digest('hex'),
    str_: (value) => value == null ? '' : String(value),
    ...overrides,
  })
  vm.runInContext(source, context)
  return { context, claims, properties, cache }
}

test('creation and polling reject anonymous callers before using AI or jobs', () => {
  const { context } = studio()
  assert.equal(context.studioPrototype_({ idea: 'An example website' }).error, 'auth_required')
  assert.equal(context.studioStatus_({ job: 'anything' }).error, 'auth_required')
})

test('Google verification checks audience, issuer, expiry, subject and verified email', () => {
  for (const invalid of [
    { aud: 'another-client' }, { iss: 'https://example.com' },
    { exp: 1 }, { exp: 'invalid' }, { sub: '' }, { email_verified: false },
  ]) {
    const { context, claims } = studio()
    Object.assign(claims, invalid)
    assert.equal(context.studioUser_(token).error, 'auth_required', JSON.stringify(invalid))
  }
  const { context } = studio()
  const user = context.studioUser_(token)
  assert.equal(user.error, undefined)
  assert.ok(user.expires > Date.now())
  assert.notEqual(user.id, '123456789')
})

test('missing configuration stays locked and configuration never exposes the Drive folder', () => {
  const { context, properties } = studio()
  assert.equal(JSON.stringify(context.studioConfig_()).includes('test-folder'), false)
  delete properties.STUDIO_GOOGLE_CLIENT_ID
  assert.equal(context.studioUser_(token).error, 'auth_unavailable')
  assert.equal(context.studioConfig_().ready, false)
})

test('cached Google verification is invalidated when the configured audience changes', () => {
  const { context, properties } = studio()
  assert.equal(context.studioUser_(token).error, undefined)
  properties.STUDIO_GOOGLE_CLIENT_ID = 'changed.apps.googleusercontent.com'
  assert.equal(context.studioUser_(token).error, 'auth_required')
})

test('a signed-in user cannot poll another user’s generation job', () => {
  const { context } = studio()
  context.studioJobRead_ = () => ({ u: 'different-user' })
  assert.equal(context.studioStatus_({ token, job: 'valid-signed-job' }).error, 'invalid')
})

test('Google sign-in issues a 30-day opaque session and email-derived greeting', () => {
  const { context, claims, properties, cache } = studio()
  const before = Date.now()
  const result = context.studioSignIn_(token)
  assert.equal(result.ok, true)
  assert.match(result.token, /^YNK-SESSION-[a-f0-9]{64}$/)
  assert.equal(result.greeting, 'Snow')
  assert.ok(result.expires >= before + 30 * 86400000)
  const key = Object.keys(properties).find((key) => key.startsWith('STUDIO_SESSION_'))
  assert.ok(key)
  assert.equal(JSON.stringify(properties).includes(result.token), false)
  assert.equal(properties[key].includes(claims.email), false)
  assert.equal(properties[key].includes(claims.sub), false)
  claims.exp = 1
  cache.clear()
  assert.equal(context.studioUser_(result.token).greeting, 'Snow')
})

test('remembered sessions reject tampering, expiry and changed OAuth audience', () => {
  for (const change of ['token', 'expiry', 'audience']) {
    const { context, properties } = studio()
    const result = context.studioSignIn_(token)
    let value = result.token
    if (change === 'token') value = value.slice(0, -1) + (value.endsWith('0') ? '1' : '0')
    if (change === 'audience') properties.STUDIO_GOOGLE_CLIENT_ID = 'other.apps.googleusercontent.com'
    if (change === 'expiry') {
      const key = Object.keys(properties).find((key) => key.startsWith('STUDIO_SESSION_'))
      const saved = JSON.parse(properties[key])
      saved.expires = Date.now() - 1
      properties[key] = JSON.stringify(saved)
    }
    assert.equal(context.studioSessionRead_(value).error, 'auth_required', change)
  }
})

test('sign-in refreshes legacy cached verification before persisting the greeting', () => {
  const { context, cache } = studio()
  context.studioUser_(token)
  for (const [key, value] of cache) {
    const saved = JSON.parse(value)
    delete saved.greeting
    cache.set(key, JSON.stringify(saved))
  }
  assert.equal(context.studioSignIn_(token).greeting, 'Snow')
})

test('sign-out revokes sessions immediately and sessions cannot mint new sessions', () => {
  const { context } = studio()
  const result = context.studioSignIn_(token)
  assert.equal(context.studioSignIn_(result.token).error, 'auth_required')
  assert.equal(context.studioSignOut_(result.token).ok, true)
  assert.equal(context.studioUser_(result.token).error, 'auth_required')
  assert.equal(context.studioSignOut_(result.token).ok, true)
  assert.equal(context.studioSignIn_('invalid').error, 'auth_required')
})

test('sign-in cleans up only expired session records and enforces storage capacity', () => {
  const { context, properties } = studio()
  properties.UNRELATED_SETTING = 'keep'
  properties.STUDIO_SESSION_expired = JSON.stringify({ expires: 1 })
  assert.equal(context.studioSignIn_(token).ok, true)
  assert.equal(properties.STUDIO_SESSION_expired, undefined)
  assert.equal(properties.UNRELATED_SETTING, 'keep')
  for (let i = 0; i < 499; i++) properties[`STUDIO_SESSION_fixture${i}`] = JSON.stringify({ expires: Date.now() + 86400000 })
  assert.equal(context.studioSignIn_(token).error, 'auth_unavailable')
})

function files(names) {
  let index = 0
  return {
    hasNext: () => index < names.length,
    next: () => {
      const name = names[index++]
      return { getName: () => name, getSize: () => 1000, getBlob: () => ({ getDataAsString: () => name }) }
    },
  }
}

test('template selection matches descriptive filenames and ignores non-HTML assets', () => {
  const { context } = studio({
    DriveApp: { getFolderById: () => ({ getFiles: () => files(['agency.html', 'bakery-menu.html', 'bakery.jpg']) }) },
  })
  context.studioAssemble_ = (html) => ({ title: html, body: 'x'.repeat(300) })
  assert.equal(context.studioAsset_('A bakery with a menu').title, 'bakery-menu.html')
})

test('missing, inaccessible or empty libraries fail explicitly instead of generating from scratch', () => {
  const { context, properties } = studio({
    DriveApp: { getFolderById: () => ({ getFiles: () => files([]) }) },
  })
  assert.equal(context.studioAsset_('A website').error, 'assets_unavailable')
  context.DriveApp.getFolderById = () => { throw new Error('Access denied') }
  assert.equal(context.studioAsset_('A website').error, 'assets_unavailable')
  delete properties.STUDIO_ASSET_FOLDER_ID
  assert.equal(context.studioAsset_('A website').error, 'assets_unavailable')
})

test('new generations adapt a selected template; refinements reuse the current page instead', () => {
  const { context, properties } = studio({
    ASK_LANGS: { en: 'English' },
    aiFlood_: () => false,
    aiGuard_: () => '',
    rateLimit_: () => true,
    Utilities: { getUuid: () => 'test-nonce' },
    esc_: (value) => value,
  })
  properties.OPENAI_API_KEY = 'test-key'
  context.studioUser_ = () => ({ id: 'test-user' })
  context.passFind_ = () => ({ row: { pass_id: 'test-pass' } })
  context.studioCanary_ = () => 'test-canary'
  context.studioSystem_ = () => 'system'
  context.studioModel_ = () => 'test-model'
  context.studioParts_ = () => ({ title: 'Current', css: '', body: '<p>Current page</p>' })
  context.studioFinish_ = () => ({ ok: true })
  let assetReads = 0
  let input
  context.studioAsset_ = () => { assetReads++; return { title: 'Bakery', css: '.cake{}', body: '<p>Template layout</p>' } }
  context.studioCall_ = (_key, _method, _path, payload) => {
    input = payload.input
    return { code: 200, body: {} }
  }
  assert.equal(context.studioPrototype_({ token, idea: 'A bakery website', pass: 'test-pass' }).ok, true)
  assert.match(input, /<reference_template>[\s\S]*Template layout/)
  assert.match(input, /Adapt the reference template/)
  assert.equal(assetReads, 1)
  assert.equal(context.studioPrototype_({ token, idea: 'A bakery website', pass: 'test-pass', refine: 'Make it green', html: 'current' }).ok, true)
  assert.match(input, /<current_page>[\s\S]*Current page/)
  assert.doesNotMatch(input, /<reference_template>/)
  assert.equal(assetReads, 1)
  context.studioAsset_ = () => ({ error: 'assets_unavailable' })
  input = null
  assert.equal(context.studioPrototype_({ token, idea: 'A bakery website', pass: 'test-pass' }).error, 'assets_unavailable')
  assert.equal(input, null)
})
