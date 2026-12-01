/**
 * Site changes (YNK Staging tab): push a waiting Claude / ChatGPT branch live, or revert a recent change on main.
 * Both go through a pull request that is merged right away, so main keeps a public record and the site redeploys.
 * A revert adds a new change; nothing is deleted from history, and a revert can itself be reverted.
 */

const CHANGES = {
  branchRe: /^(claude|chatgpt|codex)\/[A-Za-z0-9._\/-]{1,100}$/,
  historySize: 20,
  maxBranches: 15,
  // GitHub compare lists at most 300 files; anything near that is checked from VS Code instead.
  maxFiles: 250,
}

// Same list as AGENTS.md and the deploy check: these change only from VS Code.
const OWNER_ONLY_RE = /^\.github\/|^AGENTS\.md$|^CLAUDE\.md$|^ynk-react\/vite\.config\.js$|^ynk-react\/src\/main\.jsx$|^ynk-react\/src\/config\/|(^|\/)appsscript\.json$|(^|\/)\.clasp(rc)?\.json$|(^|\/)\.claspignore$|(^|\/)Private\.gs$|^Admin\/|(^|\/)CNAME$|^lambda\/|\.ps1$|(^|\/)package(-lock)?\.json$|(^|\/)\.env|(^|\/)\.gitignore$|\.code-workspace$/

function adminChanges() {
  assertAdmin_()
  return changesView_(getToken_())
}

function adminPushChange(branch) {
  assertAdmin_()
  branch = str_(branch)
  if (!CHANGES.branchRe.test(branch)) throw new Error('Only claude/, chatgpt/ and codex/ branches can be pushed from Staging.')
  const lock = LockService.getScriptLock()
  if (!lock.tryLock(30000)) throw new Error('Another publish is running. Try again in a minute.')
  const token = getToken_()
  try {
    const cmp = gh_(token, 'GET', `/compare/${CONFIG.baseBranch}...${branch}`)
    if (!cmp.ahead_by) throw new Error('This branch has nothing new for the site.')
    const files = changedPaths_(cmp.files)
    if (files.length > CHANGES.maxFiles) throw new Error('This branch changes too many files to check here. Merge it from VS Code.')
    const ownerOnly = files.filter((f) => OWNER_ONLY_RE.test(f))
    if (ownerOnly.length) throw new Error(`It changes owner-only files (${ownerOnly.slice(0, 5).join(', ')}). Merge it from VS Code instead.`)

    let pr = gh_(token, 'GET', `/pulls?state=open&base=${CONFIG.baseBranch}&head=${CONFIG.owner}:${branch}`)[0]
    if (!pr) {
      const own = cmp.commits.filter((c) => c.parents.length === 1)
      const last = own[own.length - 1] || cmp.commits[cmp.commits.length - 1]
      pr = gh_(token, 'POST', '/pulls', { title: firstLine_(last.commit.message), head: branch, base: CONFIG.baseBranch, body: 'Pushed live from YNK Staging.' })
    }
    try {
      mergePr_(token, pr.number)
    } catch (e) {
      if (cmp.behind_by) throw new Error(`Could not push: the branch is ${cmp.behind_by} change(s) behind the site and likely conflicts. Ask the assistant to update it from main. (${e.message})`)
      throw e
    }
    deleteBranch_(token, branch)
  } finally {
    lock.releaseLock()
  }
  return changesView_(token)
}

function adminRevertChange(sha) {
  assertAdmin_()
  sha = str_(sha).toLowerCase()
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('Unknown change.')
  const lock = LockService.getScriptLock()
  if (!lock.tryLock(30000)) throw new Error('Another publish is running. Try again in a minute.')
  const token = getToken_()
  try {
    const commit = gh_(token, 'GET', `/commits/${sha}`)
    if (!commit.parents.length) throw new Error('The first change in the repository cannot be reverted.')
    const parent = commit.parents[0].sha
    const title = firstLine_(commit.commit.message)

    const since = gh_(token, 'GET', `/compare/${sha}...${CONFIG.baseBranch}`)
    if (since.status !== 'ahead' && since.status !== 'identical') throw new Error('This change is not on the live site.')
    const change = gh_(token, 'GET', `/compare/${parent}...${sha}`)
    const paths = changedPaths_(change.files)
    if (!paths.length) throw new Error('This change has no files to revert.')
    if (paths.length > CHANGES.maxFiles || (since.files || []).length > CHANGES.maxFiles) throw new Error('Too many files to revert safely here. Revert it from VS Code.')
    const ownerOnly = paths.filter((f) => OWNER_ONLY_RE.test(f))
    if (ownerOnly.length) throw new Error(`It touches owner-only files (${ownerOnly.slice(0, 5).join(', ')}). Revert it from VS Code.`)
    // Never overwrite newer work: a later change to the same files must be reverted first (newest first).
    const later = {}
    changedPaths_(since.files).forEach((p) => { later[p] = true })
    const conflicts = paths.filter((p) => later[p])
    if (conflicts.length) throw new Error(`A later change also edited ${conflicts.slice(0, 3).join(', ')}${conflicts.length > 3 ? ` and ${conflicts.length - 3} more` : ''}. Revert the newer change first, or revert from VS Code.`)

    const parentTree = gh_(token, 'GET', `/git/trees/${gh_(token, 'GET', `/git/commits/${parent}`).tree.sha}?recursive=1`)
    if (parentTree.truncated) throw new Error('The repository is too large to revert here. Revert it from VS Code.')
    const before = {}
    parentTree.tree.forEach((e) => { before[e.path] = e })
    const tree = paths.map((p) => {
      const e = before[p]
      if (e && e.type !== 'blob') throw new Error(`${p} is not a regular file. Revert it from VS Code.`)
      return e ? { path: p, mode: e.mode, type: 'blob', sha: e.sha } : { path: p, mode: '100644', type: 'blob', sha: null }
    })

    const headSha = gh_(token, 'GET', `/git/ref/heads/${CONFIG.baseBranch}`).object.sha
    const headTree = gh_(token, 'GET', `/git/commits/${headSha}`).tree.sha
    const treeSha = gh_(token, 'POST', '/git/trees', { base_tree: headTree, tree }).sha
    if (treeSha === headTree) throw new Error('This change is already undone on the site.')
    const prTitle = `Revert "${title}"`.slice(0, 250)
    const body = `This reverts commit ${sha}.\n\nReverted from YNK Staging.`
    const commitSha = gh_(token, 'POST', '/git/commits', { message: `${prTitle}\n\n${body}`, tree: treeSha, parents: [headSha] }).sha
    const branch = `staging/revert-${sha.slice(0, 7)}-${Utilities.formatDate(new Date(), 'UTC', 'yyyyMMdd-HHmmss')}`
    gh_(token, 'POST', '/git/refs', { ref: `refs/heads/${branch}`, sha: commitSha })
    const pr = gh_(token, 'POST', '/pulls', { title: prTitle, head: branch, base: CONFIG.baseBranch, body })
    mergePr_(token, pr.number, { commit_title: `${prTitle} (#${pr.number})`, commit_message: body })
    deleteBranch_(token, branch)
  } finally {
    lock.releaseLock()
  }
  return changesView_(token)
}

function changesView_(token) {
  const commits = gh_(token, 'GET', `/commits?sha=${CONFIG.baseBranch}&per_page=${CHANGES.historySize}`)
  const deploys = deployRuns_(token)
  const reverted = {}
  commits.forEach((c) => {
    const m = c.commit.message.match(/This reverts commit ([0-9a-f]{40})/)
    if (m) reverted[m[1]] = true
  })
  const history = commits.map((c) => ({
    sha: c.sha,
    short: c.sha.slice(0, 7),
    title: firstLine_(c.commit.message),
    by: changeAuthor_(c),
    date: c.commit.committer.date,
    url: c.html_url,
    reverted: Boolean(reverted[c.sha]),
    deploy: deploys.byCommit[c.sha] || '',
    live: c.sha === deploys.liveSha,
  }))
  return { pending: pendingBranches_(token), history, repoUrl: `https://github.com/${CONFIG.owner}/${CONFIG.repo}` }
}

function pendingBranches_(token) {
  const branches = gh_(token, 'GET', '/branches?per_page=100')
    .filter((b) => CHANGES.branchRe.test(b.name)).slice(0, CHANGES.maxBranches)
  if (!branches.length) return []
  const prs = {}
  // Newest first, so the first pull request seen for a branch is its latest one.
  gh_(token, 'GET', `/pulls?state=all&base=${CONFIG.baseBranch}&sort=created&direction=desc&per_page=100`).forEach((p) => {
    if (p.head.repo && p.head.repo.full_name === `${CONFIG.owner}/${CONFIG.repo}` && !prs[p.head.ref]) prs[p.head.ref] = p
  })
  return ghGetAll_(token, branches.map((b) => `/compare/${CONFIG.baseBranch}...${b.name}`)).map((cmp, i) => {
    if (!cmp || !cmp.ahead_by) return null
    const name = branches[i].name
    const pr = prs[name]
    // Its pull request was already merged (squash leaves the branch "ahead") or closed: nothing is waiting.
    if (pr && pr.state !== 'open') return null
    const files = changedPaths_(cmp.files)
    const own = cmp.commits.filter((c) => c.parents.length === 1)
    const last = own[own.length - 1] || cmp.commits[cmp.commits.length - 1]
    return {
      branch: name,
      by: /^claude\//.test(name) ? 'Claude' : 'ChatGPT',
      title: pr ? pr.title : firstLine_(last.commit.message),
      commits: cmp.ahead_by,
      behind: cmp.behind_by,
      files: files.length,
      sample: files.slice(0, 8),
      ownerOnly: files.filter((f) => OWNER_ONLY_RE.test(f)),
      tooMany: files.length > CHANGES.maxFiles,
      date: last.commit.committer.date,
      url: pr ? pr.html_url : `https://github.com/${CONFIG.owner}/${CONFIG.repo}/compare/${CONFIG.baseBranch}...${name}`,
    }
  }).filter(Boolean).sort((a, b) => (a.date < b.date ? 1 : -1))
}

// Deploy status per commit from the Pages workflow; empty if the token cannot read Actions.
function deployRuns_(token) {
  const out = { byCommit: {}, liveSha: '' }
  try {
    const runs = gh_(token, 'GET', `/actions/workflows/deploy.yml/runs?branch=${CONFIG.baseBranch}&per_page=30`).workflow_runs || []
    runs.forEach((r) => {
      if (!out.liveSha && r.status === 'completed' && r.conclusion === 'success') out.liveSha = r.head_sha
      if (out.byCommit[r.head_sha]) return
      out.byCommit[r.head_sha] = r.status !== 'completed' ? 'deploying' : r.conclusion === 'success' ? 'deployed' : r.conclusion === 'cancelled' ? 'skipped' : 'failed'
    })
  } catch (e) {
    console.warn(`Deploy runs: ${e.message || e}`)
  }
  return out
}

function changeAuthor_(c) {
  const msg = str_(c.commit.message)
  const login = str_(c.author && c.author.login)
  if (/claude/i.test(login) || /co-authored-by:[^\n]*(claude|anthropic)/i.test(msg)) return 'Claude'
  if (/codex|chatgpt|openai/i.test(login) || /co-authored-by:[^\n]*(codex|chatgpt|openai)/i.test(msg)) return 'ChatGPT'
  if (/^Intelligence: (publish|take down)/.test(msg) || /YNK Staging/.test(msg)) return 'Staging'
  return 'Owner'
}

function changedPaths_(files) {
  const out = {}
  ;(files || []).forEach((f) => {
    out[f.filename] = true
    if (f.previous_filename) out[f.previous_filename] = true
  })
  return Object.keys(out)
}

function firstLine_(message) {
  return str_(message).split('\n')[0].slice(0, 200)
}

function deleteBranch_(token, branch) {
  try {
    UrlFetchApp.fetch(`https://api.github.com/repos/${CONFIG.owner}/${CONFIG.repo}/git/refs/heads/${branch}`, {
      method: 'delete', muteHttpExceptions: true,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    })
  } catch (e) {
    console.warn(`Delete branch ${branch}: ${e.message || e}`)
  }
}

function ghGetAll_(token, paths) {
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
  return UrlFetchApp.fetchAll(paths.map((p) => ({ url: `https://api.github.com/repos/${CONFIG.owner}/${CONFIG.repo}${p}`, headers, muteHttpExceptions: true })))
    .map((res) => {
      if (res.getResponseCode() !== 200) return null
      try { return JSON.parse(res.getContentText()) } catch (e) { return null }
    })
}
