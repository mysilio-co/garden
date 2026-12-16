import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready } from './helpers.mjs'

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

const HARNESS_DID = 'did:plc:harnessharnessharnessxx'
const KNOT = 'https://knot.test'
const SITE_DID = 'did:plc:sitesitesitesiterepoaaaa'
const TOOL_DID = 'did:plc:tooltooltooltoolrepobbbb'
const CLAIMED_DID = 'did:plc:claimedclaimedrepocccccc'
const SOMEONE_ELSE = 'did:plc:someoneelsesomeoneelsexx'

const person = { name: 'Garden Tester', email: 'tester@example.com', when: '2026-12-01T10:00:00Z' }
const commit = (hash, message) => ({ hash, author: person, committer: person, message, tree: `tree${hash}` })
const fileEntry = (name, size) => ({ name, mode: '0100644', size, lastCommit: commit('c1', 'first commit\n') })
const folderEntry = (name) => ({ name, mode: '0040000', size: 0, lastCommit: commit('c1', 'first commit\n') })
const markdown = (text) => ({ $type: 'org.tangled.markup.markdown', text })
const inline = (text) => ({ $type: 'org.tangled.markup.markdown#inline', text })

const declaration = (slug, repo) => {
  const uri = `at://${HARNESS_DID}/org.tangled.repo.declaration/${slug}`
  return [uri, { uri, value: { $type: 'org.tangled.repo.declaration', repo, createdAt: '2026-12-01T10:00:00Z' } }]
}

const repos = {
  [SITE_DID]: {
    manifest: { name: 'example-site', owner: HARNESS_DID, description: 'the source of a personal website' },
    defaultBranch: 'main',
    branches: ['main', 'draft-about-page'],
    trees: {
      '': [folderEntry('src'), fileEntry('README.md', 42), fileEntry('package.json', 310)],
      src: [fileEntry('index.html', 120), fileEntry('style.css', 80)],
    },
    blobs: {
      'README.md': '# example-site\n\nBuilt and deployed from this repository.\n',
      'src/index.html': '<h1>Hello from the example site</h1>\n',
    },
    commits: [commit('c3', 'Add the about page\n\nWith a photo.\n'), commit('c2', 'Fix the footer link\n'), commit('c1', 'first commit\n')],
    issues: [
      { rkey: '3lissueaaaaa', title: 'Add a talks page', body: 'List the talks from this year.', state: 'open' },
      { rkey: '3lissuebbbbb', title: 'Fix the broken footer link', body: 'It points at the old domain.', state: 'closed' },
      { rkey: '3lissueccccc', title: 'Merge the about page draft', body: 'Ready to go live.', state: 'open', targetBranch: 'main' },
    ],
  },
  [TOOL_DID]: {
    manifest: { name: 'notes-tool', owner: HARNESS_DID, description: 'a small command line tool' },
    defaultBranch: 'main',
    branches: ['main'],
    trees: { '': [fileEntry('main.go', 500)] },
    blobs: { 'main.go': 'package main\n' },
    commits: [commit('d1', 'first commit\n')],
    issues: [],
  },
  [CLAIMED_DID]: {
    manifest: { name: 'not-yours', owner: SOMEONE_ELSE, description: 'a repository another account owns' },
    defaultBranch: 'main',
    branches: ['main'],
    trees: { '': [fileEntry('SECRET-LOOKING.md', 10)] },
    blobs: {},
    commits: [commit('e1', 'first commit\n')],
    issues: [],
  },
}

const didDocument = (did) => ({
  id: did,
  service: [
    { id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: KNOT },
    { id: '#tangled_knot', type: 'TangledKnot', serviceEndpoint: KNOT },
  ],
})

function knotAnswer(url) {
  const q = url.searchParams
  const method = url.pathname.replace('/xrpc/', '')
  const repo = repos[q.get('repo')]
  if (!repo) return { status: 400, body: { error: 'RepoNotFound', message: 'Repo is not registered on this knot' } }
  if (method === 'com.atproto.repo.getRecord' && q.get('collection') === 'org.tangled.repo.manifest') {
    const value = { $type: 'org.tangled.repo.manifest', declaration: { name: repo.manifest.name, owner: repo.manifest.owner }, description: repo.manifest.description, createdAt: '2026-12-01T10:00:00Z', 'x-tngl-editor': repo.manifest.owner }
    return { status: 200, body: { uri: `at://${q.get('repo')}/org.tangled.repo.manifest/self`, cid: 'bafymanifest', value } }
  }
  if (method === 'com.atproto.repo.listRecords' && q.get('collection') === 'org.tangled.track.ticket') {
    const records = repo.issues.map((i) => ({
      uri: `at://${q.get('repo')}/org.tangled.track.ticket/${i.rkey}`,
      cid: `bafy${i.rkey}`,
      value: { $type: 'org.tangled.track.ticket', title: inline(i.title), body: markdown(i.body), state: i.state, ...(i.targetBranch ? { targetBranch: i.targetBranch } : {}), createdAt: '2026-12-02T10:00:00Z', 'x-tngl-editor': HARNESS_DID },
    }))
    return { status: 200, body: { records } }
  }
  if (method === 'com.atproto.repo.listRecords') return { status: 200, body: { records: [] } }
  if (method === 'org.tangled.git.listBranches') {
    const branches = repo.branches.map((name) => ({ name, oid: repo.commits[0].hash, message: repo.commits[0].message, author: person, committer: person }))
    return { status: 200, body: { branches, total: branches.length, defaultBranch: repo.defaultBranch } }
  }
  if (method === 'org.tangled.git.getTree') {
    const entries = repo.trees[q.get('path') ?? '']
    if (!entries) return { status: 400, body: { error: 'PathNotFound', message: 'Path not found in repository tree' } }
    return { status: 200, body: { entries, lastCommit: repo.commits[0] } }
  }
  if (method === 'org.tangled.git.getBlob') {
    const text = repo.blobs[q.get('path') ?? '']
    if (text === undefined) return { status: 404, body: { error: 'FileNotFound', message: 'file not found at specified path' } }
    return { status: 200, raw: text }
  }
  if (method === 'org.tangled.git.listCommits') return { status: 200, body: { commits: repo.commits } }
  return { status: 400, body: { error: 'InvalidRequest', message: `the test knot has no ${method}` } }
}

async function open(declarations, { knotDown = [] } = {}) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  const knotRequests = []
  await context.addInitScript((seed) => {
    if (!sessionStorage.getItem('harness:server')) sessionStorage.setItem('harness:server', seed)
  }, JSON.stringify({ repo: declarations }))
  await context.route('https://plc.directory/**', (route) => {
    const did = decodeURIComponent(new URL(route.request().url()).pathname.slice(1))
    if (!repos[did]) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ message: `DID not registered: ${did}` }) })
    return route.fulfill({ status: 200, contentType: 'application/did+ld+json', body: JSON.stringify(didDocument(did)) })
  })
  await context.route(`${KNOT}/**`, (route) => {
    const request = route.request()
    const url = new URL(request.url())
    knotRequests.push({ method: request.method(), url: request.url() })
    if (knotDown.includes(url.searchParams.get('repo'))) return route.abort('connectionrefused')
    const answer = knotAnswer(url)
    const headers = { 'access-control-allow-origin': '*' }
    if (answer.raw !== undefined) return route.fulfill({ status: answer.status, headers, contentType: 'application/octet-stream', body: answer.raw })
    return route.fulfill({ status: answer.status, headers, contentType: 'application/json', body: JSON.stringify(answer.body) })
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(`${server.url}/harness`)
  await ready(page)
  return { page, context, knotRequests, errors }
}

const clickable = (scope, name) => scope.getByRole('button', { name, exact: true }).or(scope.getByRole('link', { name, exact: true })).first()
const folder = (scope, name) => scope.getByRole('button', { name: new RegExp(`^${name}( \\(folder\\))?$`) }).or(scope.getByRole('link', { name: new RegExp(`^${name}( \\(folder\\))?$`) })).first()

async function openRepositories(page) {
  const entry = clickable(page, 'Repositories')
  const drawerButton = page.getByRole('button', { name: 'Open sidebar' }).filter({ visible: true }).first()
  await Promise.race([
    entry.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {}),
    drawerButton.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {}),
  ])
  if (await entry.isVisible().catch(() => false)) await entry.click()
  else if (await drawerButton.isVisible().catch(() => false)) {
    await drawerButton.click()
    const inDrawer = clickable(page.getByRole('dialog'), 'Repositories')
    await inDrawer.waitFor({ timeout: 5000 }).catch(() => assert.fail('the drawer has no Repositories entry'))
    await inDrawer.click()
  } else assert.fail('the nav has no Repositories entry')
  await page.waitForTimeout(300)
}

async function openRepository(page, name) {
  await openRepositories(page)
  await clickable(page, name).waitFor({ timeout: 10000 })
  await clickable(page, name).click()
  await page.getByText('README.md', { exact: true }).first().or(page.getByText('main.go', { exact: true }).first()).waitFor({ timeout: 10000 })
}

const callsThatWrite = (page) => page.evaluate(() => window.harnessCalls
  .map((c) => c.path)
  .filter((p) => /putRecord|createRecord|deleteRecord|applyWrites|uploadBlob/.test(p)))

const site = declaration('example-site', SITE_DID)
const tool = declaration('notes-tool', TOOL_DID)
const claimed = declaration('not-yours', CLAIMED_DID)

test('Repositories lists each Tangled repository the person declares, by name, with its description', async () => {
  const { page, context, errors } = await open([site, tool])
  await openRepositories(page)
  await page.getByText('example-site', { exact: true }).first().waitFor({ timeout: 10000 })
  await page.getByText('notes-tool', { exact: true }).first().waitFor({ timeout: 10000 })
  assert.ok(await page.getByText('the source of a personal website').first().isVisible(), 'the manifest description is not shown')
  assert.ok(await page.getByText('a small command line tool').first().isVisible(), 'the second description is not shown')
  assert.deepEqual(errors, [])
  await context.close()
})

test('a repository whose manifest names another owner can be named but not opened, and its files are never read', async () => {
  const { page, context, knotRequests } = await open([site, claimed])
  await openRepositories(page)
  await page.getByText('example-site', { exact: true }).first().waitFor({ timeout: 10000 })
  await page.waitForTimeout(1000)
  assert.equal(await clickable(page, 'not-yours').count(), 0, 'a repository the manifest gives to another account can be opened')
  await page.goto(`${server.url}/harness#/repositories/${encodeURIComponent(HARNESS_DID)}/not-yours`)
  await page.waitForTimeout(2000)
  assert.equal(await page.getByText('SECRET-LOOKING.md').count(), 0, "the other account's files are shown")
  const readsOfItsCode = knotRequests.filter((r) => r.url.includes(encodeURIComponent(CLAIMED_DID)) || r.url.includes(CLAIMED_DID)).filter((r) => /org\.tangled\.git\.|track\.ticket/.test(r.url))
  assert.deepEqual(readsOfItsCode, [], "the other account's code or issues were read from the knot")
  await context.close()
})

test('with no Tangled repositories declared, Repositories says there are none', async () => {
  const { page, context } = await open([])
  await openRepositories(page)
  await page.getByText(/no (tangled )?repositor/i).first().waitFor({ timeout: 10000 })
  await context.close()
})

test("opening a repository shows its default branch's top-level files and folders; a folder opens to its files; a file shows its text", async () => {
  const { page, context, errors } = await open([site])
  await openRepository(page, 'example-site')
  assert.ok(await folder(page, 'src').isVisible(), 'the src folder is not listed')
  for (const name of ['README.md', 'package.json']) assert.ok(await clickable(page, name).isVisible(), `${name} is not listed`)
  await folder(page, 'src').click()
  await page.getByText('index.html', { exact: true }).first().waitFor({ timeout: 10000 })
  assert.ok(await page.getByText('style.css', { exact: true }).first().isVisible(), 'style.css is not listed in src')
  await clickable(page, 'index.html').click()
  await page.getByText('<h1>Hello from the example site</h1>').first().waitFor({ timeout: 10000 })
  assert.deepEqual(errors, [])
  await context.close()
})

test("a repository's README text is readable from its file list", async () => {
  const { page, context } = await open([site])
  await openRepository(page, 'example-site')
  await clickable(page, 'README.md').click()
  await page.getByText('Built and deployed from this repository.').first().waitFor({ timeout: 10000 })
  await context.close()
})

test("a repository shows its default branch, its other branches, and its latest commit by its first line", async () => {
  const { page, context } = await open([site])
  await openRepository(page, 'example-site')
  assert.match(await page.locator('body').innerText(), /\bmain\b/, 'the default branch is not named')
  const goTo = async (label) => {
    const tab = page.getByRole('button', { name: label }).or(page.getByRole('link', { name: label })).or(page.getByRole('tab', { name: label })).first()
    if (await tab.isVisible().catch(() => false)) { await tab.click(); await page.waitForTimeout(300) }
  }
  await goTo(/^branches$/i)
  const branchControl = page.getByRole('combobox').filter({ hasText: 'main' }).first()
  const branchesShown = async () => /draft-about-page/.test(await page.locator('body').innerText())
    || (await branchControl.isVisible().catch(() => false) && (await branchControl.innerText()).includes('draft-about-page'))
  assert.ok(await branchesShown(), 'the other branch is not shown')
  await goTo(/^commits?$/i)
  await goTo(/^history$/i)
  await page.getByText('Add the about page', { exact: true }).first().waitFor({ timeout: 10000 })
  assert.equal(await page.getByText('With a photo.').count(), 0, "a commit's body is shown in the list, not only its first line")
  await context.close()
})

test("a repository's issues show each title and whether it is open or closed, and leave out pull requests", async () => {
  const { page, context } = await open([site])
  await openRepository(page, 'example-site')
  const tab = page.getByRole('button', { name: /^issues/i }).or(page.getByRole('link', { name: /^issues/i })).or(page.getByRole('tab', { name: /^issues/i })).first()
  await tab.click()
  await page.getByText('Add a talks page', { exact: true }).first().waitFor({ timeout: 10000 })
  await page.getByText('Fix the broken footer link', { exact: true }).first().waitFor({ timeout: 10000 })
  const rowOf = (title) => page.locator('li, tr, article, [role="listitem"], [role="row"]').filter({ hasText: title }).last()
  const openRow = await rowOf('Add a talks page').innerText()
  const closedRow = await rowOf('Fix the broken footer link').innerText()
  assert.match(openRow, /\bopen/i, 'the open issue does not say it is open')
  assert.doesNotMatch(openRow, /closed/i, 'the open issue says it is closed')
  assert.match(closedRow, /\bclosed/i, 'the closed issue does not say it is closed')
  assert.equal(await page.getByText('Merge the about page draft').count(), 0, 'a pull request is listed among the issues')
  await context.close()
})

test('a repository with no issues says so', async () => {
  const { page, context } = await open([tool])
  await openRepository(page, 'notes-tool')
  const tab = page.getByRole('button', { name: /^issues/i }).or(page.getByRole('link', { name: /^issues/i })).or(page.getByRole('tab', { name: /^issues/i })).first()
  await tab.click()
  await page.getByText(/no issues/i).first().waitFor({ timeout: 10000 })
  await context.close()
})

test("when one repository's knot can't be reached, that repository says so and the others still list and open", async () => {
  const { page, context, errors } = await open([site, tool], { knotDown: [TOOL_DID] })
  await openRepositories(page)
  await page.getByText('example-site', { exact: true }).first().waitFor({ timeout: 10000 })
  await page.getByText(/notes-tool/).first().waitFor({ timeout: 10000 })
  await page.getByText(/no answer from|(couldn.t|can.t|could not|cannot|unable to) (be )?reach/i).first().waitFor({ timeout: 10000 })
  await clickable(page, 'example-site').click()
  await page.getByText('README.md', { exact: true }).first().waitFor({ timeout: 10000 })
  assert.deepEqual(errors, [])
  await context.close()
})

test('reading repositories, files, commits and issues writes nothing to the person\'s server and sends the knot only GET requests', async () => {
  const { page, context, knotRequests } = await open([site, tool])
  await openRepository(page, 'example-site')
  await folder(page, 'src').click()
  await clickable(page, 'index.html').click()
  await page.getByText('<h1>Hello from the example site</h1>').first().waitFor({ timeout: 10000 })
  const tab = page.getByRole('button', { name: /^issues/i }).or(page.getByRole('link', { name: /^issues/i })).or(page.getByRole('tab', { name: /^issues/i })).first()
  await tab.click()
  await page.getByText('Add a talks page', { exact: true }).first().waitFor({ timeout: 10000 })
  await page.waitForTimeout(500)
  assert.deepEqual(await callsThatWrite(page), [], 'reading repositories wrote to the person\'s server')
  assert.ok(knotRequests.length > 0, 'nothing was asked of the knot')
  assert.deepEqual(knotRequests.filter((r) => r.method !== 'GET' && r.method !== 'OPTIONS'), [], 'the knot was sent something other than a read')
  await context.close()
})
