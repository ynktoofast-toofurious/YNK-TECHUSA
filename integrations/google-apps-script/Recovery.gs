/**
 * Recovery: rebuilds the Staging spreadsheets when they were deleted (for example with a lost Google Drive folder).
 *
 * New IDs are stored in Script Properties and override Private.gs, so nothing private reaches this public repo:
 *   QUEUE_SHEET_ID, REGISTRY_SHEET_ID, OPS_SHEET_ID, DRIVE_ROOT_IDS (comma separated folder IDs).
 * Delete a property to go back to the Private.gs value (for example after restoring the original from Drive Trash).
 */

const RECOVERY = {
  restoredFolder: 'YNK Intelligence (Restored)',
  queueHeaders: ['article_id', 'slug', 'title_en', 'issue_date', 'type', 'tags', 'source_references', 'approval_status',
    'language_review', 'source_review', 'image_rights_review', 'doc_en_id', 'doc_fr_id', 'doc_es_id',
    'sync_state', 'pr_url', 'last_sync_hash', 'last_error', 'notes'],
  // Dropdowns Staging reads to pick values (see pickOption_). Literal values: files load in any order.
  queueOptions: {
    approval_status: ['DRAFT', 'APPROVED_FOR_SYNC', 'REJECTED'],
    language_review: ['PENDING', 'PASS', 'N/A'],
    source_review: ['PENDING', 'PASS', 'N/A'],
    image_rights_review: ['PENDING', 'PASS', 'N/A'],
    sync_state: ['NOT_SYNCED', 'PR_OPEN', 'MERGED', 'SYNC_ERROR'],
  },
  assetHeaders: ['asset_id', 'rights_status', 'use_status', 'drive_original_file_id', 'photographer_credit', 'publisher',
    'source_post_url', 'alt_en', 'alt_fr', 'alt_es', 'caption_en', 'caption_fr', 'caption_es'],
  articleImageHeaders: ['article_id', 'asset_id', 'placement', 'display_order', 'editorial_status'],
  // Opportunity and prototype columns satisfy the evidence gates in OPS_GATES.
  opsHeaders: {
    Opportunity_Registry: ['title', 'status', 'priority', 'owner', 'next_step', 'existing_solutions_comparison', 'measurement_plan', 'notes'],
    Research_Backlog: ['topic', 'status', 'priority', 'owner', 'next_step', 'notes'],
    Prototype_Tasks: ['title', 'status', 'priority', 'owner', 'next_step', 'existing_solutions_comparison', 'measurement_plan', 'notes'],
    Review_Log: ['date', 'item', 'decision', 'reviewer', 'notes'],
  },
}

let OVERRIDES_ = null
function override_(key) {
  if (!OVERRIDES_) OVERRIDES_ = PropertiesService.getScriptProperties().getProperties()
  return str_(OVERRIDES_[key])
}

function sheetOpens_(id) {
  if (!str_(id)) return false
  try { SpreadsheetApp.openById(id); return true } catch (e) { return false }
}

function folderOpens_(id) {
  try { return !DriveApp.getFolderById(id).isTrashed() } catch (e) { return false }
}

function restoredFolder_() {
  const it = DriveApp.getFoldersByName(RECOVERY.restoredFolder)
  while (it.hasNext()) {
    const f = it.next()
    if (!f.isTrashed()) return f
  }
  return null
}

function recoveryStatus_() {
  return {
    queue: sheetOpens_(CONFIG.queueSheetId),
    registry: sheetOpens_(CONFIG.registrySheetId),
    ops: sheetOpens_(ADMIN.opsSheetId),
    drive: (ADMIN.driveRootIds || []).some(folderOpens_),
    restoredFolder: Boolean(restoredFolder_()),
    restoredFolderName: RECOVERY.restoredFolder,
  }
}

// Creates whatever is missing, points Staging at it, and refills the Editorial Queue from the live site.
function adminRecover() {
  assertAdmin_()
  const lock = LockService.getScriptLock()
  if (!lock.tryLock(30000)) throw new Error('Another Staging task is running. Try again in a minute.')
  const props = PropertiesService.getScriptProperties()
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd')
  const done = []
  const reload = () => { OVERRIDES_ = null; SHEET_TZ_ = '' }
  try {
    const before = recoveryStatus_()
    if (!before.drive) {
      const folder = restoredFolder_()
      if (folder) {
        props.setProperty('DRIVE_ROOT_IDS', folder.getId())
        done.push(`Google Drive: Staging now watches "${RECOVERY.restoredFolder}".`)
      } else {
        done.push(`Google Drive: no watched folder found. Create "${RECOVERY.restoredFolder}" in My Drive, or set DRIVE_ROOT_IDS in Script Properties.`)
      }
    }
    if (!before.registry) {
      const ss = newSheet_(`YNK Image Registry (rebuilt ${stamp})`, [
        [CONFIG.assetsTab, RECOVERY.assetHeaders], [CONFIG.articleImagesTab, RECOVERY.articleImageHeaders]])
      props.setProperty('REGISTRY_SHEET_ID', ss.getId())
      done.push('Image registry: created (empty; no published article uses a registry image).')
    }
    if (!before.ops) {
      const ss = newSheet_(`YNK Operations Registry (rebuilt ${stamp})`, ADMIN.opsTabs.map(([name]) => [name, RECOVERY.opsHeaders[name] || ['title', 'status', 'notes']]))
      props.setProperty('OPS_SHEET_ID', ss.getId())
      done.push('Operations registry: created with empty lists.')
    }
    reload()
    if (!before.queue) {
      const ss = newSheet_(`YNK Editorial Queue (rebuilt ${stamp})`, [[CONFIG.queueTab, RECOVERY.queueHeaders]])
      addQueueDropdowns_(ss.getSheetByName(CONFIG.queueTab))
      props.setProperty('QUEUE_SHEET_ID', ss.getId())
      reload()
      const seeded = seedQueue_(ss, stamp)
      done.push(`Editorial Queue: created and refilled with ${seeded.total} published article(s); ${seeded.linked} linked to their Drive HTML files.`)
      if (seeded.unlinked.length) done.push(`Not linked yet (no matching EN/FR/ES HTML in Drive): ${seeded.unlinked.join(', ')}.`)
    }
    try { CacheService.getScriptCache().remove(SCAN_CACHE_KEY) } catch (e) { /* cache is optional */ }
    return { done, status: recoveryStatus_() }
  } finally {
    lock.releaseLock()
  }
}

function newSheet_(name, tabs) {
  const ss = SpreadsheetApp.create(name)
  ss.setSpreadsheetTimeZone(Session.getScriptTimeZone())
  tabs.forEach(([tab, headers], i) => {
    const sheet = i === 0 ? ss.getSheets()[0].setName(tab) : ss.insertSheet(tab)
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold')
    sheet.setFrozenRows(1)
  })
  return ss
}

function addQueueDropdowns_(sheet) {
  Object.keys(RECOVERY.queueOptions).forEach((name) => {
    const col = RECOVERY.queueHeaders.indexOf(name) + 1
    const rule = SpreadsheetApp.newDataValidation().requireValueInList(RECOVERY.queueOptions[name], true).setAllowInvalid(true).build()
    sheet.getRange(2, col, 500, 1).setDataValidation(rule)
  })
}

// One row per article live on the site, marked as published and linked to the restored Drive HTML when it matches.
// The sync fingerprint is recorded so the hourly sync and auto-publish see them as live and unchanged (no republish).
function seedQueue_(ss, stamp) {
  const token = getToken_()
  const live = liveArticles_(token)
  const metas = ghRawAll_(token, live.map((a) => `${CONFIG.contentRoot}/articles/${a.slug}/meta.json`))
  let docs = []
  try { docs = scanDrive_(true).docs } catch (e) { console.warn(`Drive scan: ${e.message || e}`) }

  const h = RECOVERY.queueHeaders
  const rows = live.map((a, i) => {
    const meta = metas[i] || {}
    const keys = [normKey_(a.title), normKey_(a.slug)]
    const ids = {}
    LANGS.forEach(([lang, col]) => {
      const hit = docs
        .filter((d) => d.html && d.lang === lang && keys.some((k) => sameKey_(k, d.key)) && closeDays_(d.date, a.date))
        .sort((x, y) => y.updated - x.updated)[0]
      if (hit) ids[col] = hit.id
    })
    const values = {
      article_id: a.articleId, slug: a.slug, title_en: a.title, issue_date: a.date, type: a.type,
      tags: (Array.isArray(meta.tags) ? meta.tags : []).join(', '),
      source_references: (Array.isArray(meta.source_references) ? meta.source_references : []).join(' '),
      approval_status: APPROVED, language_review: 'PASS', source_review: 'PASS', image_rights_review: 'PASS',
      doc_en_id: ids.docEn || '', doc_fr_id: ids.docFr || '', doc_es_id: ids.docEs || '',
      sync_state: SYNC.published, pr_url: '', last_sync_hash: '', last_error: '',
      notes: `Rebuilt ${stamp} from the live site after the original Editorial Queue was lost.`,
    }
    return h.map((k) => safeCell_(str_(values[k])))
  })
  const sheet = ss.getSheetByName(CONFIG.queueTab)
  if (rows.length) {
    // Text format keeps IDs and slugs exactly as written; the date stays a real date in the sheet's time zone,
    // which is how buildArticle_ expects it (a text date would be read as UTC and shift a day).
    const range = sheet.getRange(2, 1, rows.length, h.length)
    range.setNumberFormat('@')
    sheet.getRange(2, h.indexOf('issue_date') + 1, rows.length, 1).setNumberFormat('yyyy-mm-dd')
    range.setValues(rows)
  }
  SpreadsheetApp.flush()

  const queue = openTable_(ss.getId(), CONFIG.queueTab, QUEUE_COLS, 'articleId', ['syncHash', 'error'])
  const unlinked = []
  let linked = 0
  queue.rows.forEach((row) => {
    const label = str_(row.get('slug'))
    if (!LANGS.every(([, col]) => str_(row.get(col)))) {
      unlinked.push(label)
      queue.set(row, 'error', 'Live on the site. No matching HTML trio in Drive yet; add one to edit it from Staging.')
      return
    }
    try {
      queue.set(row, 'syncHash', buildArticle_(row, {}, []).hash)
      linked++
    } catch (e) {
      unlinked.push(label)
      queue.set(row, 'error', `Live on the site. Drive files found but could not be read: ${String(e.message || e).slice(0, 300)}`)
    }
  })
  return { total: rows.length, linked, unlinked }
}
