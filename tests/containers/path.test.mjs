import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launch, ready, toGardens } from '../browser/helpers.mjs'
import { fromEnvironment, propose } from './propose.mjs'

const NEEDED = ['GARDEN', 'PERSON_HANDLE', 'PERSON_PASSWORD', 'AGENT_PASSWORD_FILE']
const missing = NEEDED.filter((name) => !process.env[name])
if (missing.length) throw new Error(`not set: ${missing.join(', ')}`)
const { GARDEN, PERSON_HANDLE, PERSON_PASSWORD, AGENT_PASSWORD_FILE } = process.env
const env = fromEnvironment()
const PDS = new URL(process.env.PDS).origin

const DOMAIN = `site-${Date.now().toString(36)}.test`
const WORDS = 'The ferry leaves at dawn.'
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="stylesheet" href="site.css"></head><body><main><p>${WORDS}</p></main></body></html>`

let browser, files
before(async () => { files = fs.mkdtempSync(path.join(os.tmpdir(), 'path-')); browser = await launch() })
after(async () => { await browser?.close(); if (files) fs.rmSync(files, { recursive: true, force: true }) })

async function read(base, nsid, params) {
  const ask = () => fetch(`${base}/xrpc/${nsid}?${new URLSearchParams(params)}`)
  let res = await ask()
  for (let tries = 0; res.status === 429 && tries < 5; tries++) { await new Promise((done) => setTimeout(done, 1000 * 2 ** tries)); res = await ask() }
  const body = await res.json()
  assert.equal(res.status, 200, `${nsid} answered ${res.status} ${body.error ?? ''}`)
  return body
}

const recordOf = async (base, repo, collection, rkey) => (await read(base, 'com.atproto.repo.getRecord', { repo, collection, rkey })).value
const mainOf = async (site) => (await read(env.knot, 'org.tangled.git.getBranch', { repo: site, name: 'main' })).hash
const historyOf = async (site) => (await read(env.knot, 'org.tangled.git.listCommits', { repo: site, ref: 'main', limit: '50' })).commits.map((c) => c.hash)

async function consent(page) {
  await page.waitForURL((url) => url.origin === PDS, { timeout: 30000 })
  const password = page.locator('input[type=password]')
  const authorize = page.getByRole('button', { name: /Authorize|Accept|Allow/i })
  await password.or(authorize).first().waitFor({ timeout: 30000 })
  if (await password.isVisible()) { await password.fill(PERSON_PASSWORD); await password.press('Enter') }
  await authorize.click({ timeout: 30000 })
  await page.waitForURL((url) => url.origin === new URL(GARDEN).origin, { timeout: 30000 })
  await ready(page)
}

async function signIn(page) {
  await page.goto(GARDEN)
  await page.getByPlaceholder('you.bsky.social').fill(PERSON_HANDLE)
  await page.getByRole('button', { name: /Next/ }).click()
  await consent(page)
}

/** The visits to the account server, as they happen: one sign-in is one visit. */
function visitsToServer(page) {
  const visits = []
  let there = false
  page.on('framenavigated', (frame) => {
    if (frame !== page.mainFrame() || !/^https?:/.test(frame.url())) return
    const now = new URL(frame.url()).origin === PDS
    if (now && !there) visits.push(new URL(frame.url()).pathname)
    there = now
  })
  return visits
}

async function newRepository(page, name = DOMAIN) {
  const form = page.getByRole('form', { name: 'New repository' })
  const domain = page.getByLabel('Domain', { exact: true })
  await domain.fill(name)
  await domain.blur()
  await page.getByRole('button', { name: 'New repository', exact: true }).click()
  await form.getByRole('button', { name: 'Create', exact: true }).click()
  await form.waitFor({ state: 'detached', timeout: 60000 })
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('status').filter({ hasText: /^Saved$/ }).waitFor({ timeout: 30000 })
  return (await recordOf(PDS, PERSON_HANDLE, 'org.tangled.repo.declaration', name)).repo
}

async function approve(page, t) {
  const button = page.getByRole('button', { name: 'Approve', exact: true })
  const answer = page.locator('.builder-preview-status')
  const deadline = Date.now() + 90000
  for (let presses = 1; ; presses++) {
    await button.click({ timeout: 30000 })
    await page.waitForFunction(() => /^Approved$|^Not |not approved|^Adds or changes /i.test(document.querySelector('.builder-preview-status')?.textContent ?? ''), null, { timeout: 60000 })
    const said = (await answer.textContent()).trim()
    t.diagnostic(`Approve, press ${presses}: ${said}`)
    if (said === 'Approved') return
    assert.ok(Date.now() < deadline, `still refused after ${presses} presses: ${said}`)
    await page.waitForTimeout(3000)
  }
}

test('a person makes a site, writes in the chat, and approves two changes an agent proposes', async (t) => {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 }, ignoreHTTPSErrors: true })
  const page = await context.newPage()
  const band = page.locator('.garden-band')
  const preview = page.frameLocator('iframe[title="Proposed site preview"]')
  const offered = page.getByRole('button', { name: 'Approve', exact: true })

  const visits = visitsToServer(page)
  await signIn(page)
  await toGardens(page)

  await band.getByRole('link', { name: 'Settings', exact: true }).click()
  const site = await newRepository(page)
  t.diagnostic(`repository: ${site}`)
  await page.getByLabel('Agent id').fill(env.agentsName)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: /^Remove / }).waitFor({ timeout: 30000 })

  await band.getByRole('button', { name: 'Website', exact: true }).click()
  await page.getByLabel('Message', { exact: true }).fill(WORDS)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.locator('.chat-mine').filter({ hasText: WORDS }).last().waitFor({ timeout: 30000 })
  assert.equal(await offered.count(), 0, 'something was proposed already')

  const start = await mainOf(site)
  const change = (title) => propose({ env, passwordFile: AGENT_PASSWORD_FILE, site, copy: DOMAIN, files, title, send: true, say: (line) => t.diagnostic(line) })
  fs.writeFileSync(path.join(files, 'index.html'), PAGE)
  const first = await change('Ferry page')
  await offered.waitFor({ timeout: 45000 })
  await preview.getByText(WORDS).waitFor({ timeout: 30000 })
  assert.equal(await mainOf(site), start, 'the site changed before Approve')
  await approve(page, t)
  assert.ok((await historyOf(site)).includes(first.head), "the approved version is not in the site's history")

  fs.rmSync(path.join(files, 'index.html'))
  fs.writeFileSync(path.join(files, 'site.css'), 'body{font:18px/1.5 Georgia,serif;background:#dfe8d8}')
  const second = await change('Green page')
  assert.equal((await recordOf(env.knot, site, 'org.tangled.track.ticket', first.ticket.split('/').pop())).state, 'completed')
  await offered.waitFor({ timeout: 45000 })
  await approve(page, t)
  assert.ok((await historyOf(site)).includes(second.head), "the second approved version is not in the site's history")

  await band.getByRole('button', { name: 'Content', exact: true }).click()
  const history = page.waitForResponse((r) => r.url().includes('org.tangled.git.listCommits'))
  await band.getByRole('button', { name: 'Website', exact: true }).click()
  await history
  await page.waitForTimeout(1500)
  assert.equal(await offered.count(), 0, 'a merged change is offered again')

  await page.reload()
  await ready(page)
  await page.waitForTimeout(3000)
  assert.equal(visits.length, 1, `the person was sent to their server ${visits.length} times: ${visits.join(', ')}`)
  await context.close()
})

test('a repository made with no commits is given its first one when its garden is opened', async (t) => {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 }, ignoreHTTPSErrors: true })
  const page = await context.newPage()
  const name = `empty-${Date.now().toString(36)}.test`
  await page.route('**/xrpc/org.tangled.repo.createRepo', async (route) => {
    const { source: _starter, ...rest } = route.request().postDataJSON() ?? {}
    return route.request().method() === 'POST' ? route.continue({ postData: JSON.stringify(rest) }) : route.continue()
  })
  const pushes = []
  let held = true
  await page.route('**/git-receive-pack', async (route) => {
    if (route.request().method() === 'POST') pushes.push(route.request().url())
    return held ? route.abort('connectionrefused') : route.continue()
  })
  await signIn(page)
  await toGardens(page)
  const band = page.locator('.garden-band')
  await band.getByRole('link', { name: 'Settings', exact: true }).click()
  const site = await newRepository(page, name)
  const branches = async () => (await read(env.knot, 'org.tangled.git.listBranches', { repo: site })).branches.map((b) => b.name)
  assert.deepEqual(await branches(), [], 'the repository was not made empty')
  held = false
  await band.getByRole('button', { name: 'Website', exact: true }).click()
  const deadline = Date.now() + 30000
  while (!(await branches()).length && Date.now() < deadline) await page.waitForTimeout(1000)
  assert.deepEqual(await branches(), ['main'])
  const first = await mainOf(site)
  assert.equal(first, '6b2184c19d95603a9937cf2de0ad51f47a5feb9b')
  assert.deepEqual(await historyOf(site), [first])
  const sent = pushes.length
  await page.reload()
  await ready(page)
  await page.waitForTimeout(3000)
  assert.equal(pushes.length, sent, 'it was pushed to again')
  t.diagnostic(`${site}: main at ${first}`)

  fs.rmSync(files, { recursive: true, force: true })
  fs.mkdirSync(files)
  fs.writeFileSync(path.join(files, 'index.html'), PAGE)
  await propose({ env, passwordFile: AGENT_PASSWORD_FILE, site, copy: name, files, title: 'Ferry page', send: true, say: (line) => t.diagnostic(line) })
  await context.close()
})

for (const answer of ['yes', 'no']) test(`someone signed in with a smaller grant is asked once, on opening Garden, and answers ${answer}`, async () => {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 }, ignoreHTTPSErrors: true })
  const page = await context.newPage()
  const narrowed = []
  const narrow = async (route) => {
    const form = new URLSearchParams(route.request().postData() ?? '')
    if (!form.has('scope')) return route.continue()
    form.set('scope', form.get('scope').split(' ').filter((s) => s === 'atproto' || s.startsWith('space:') || s.startsWith('blob:')).join(' '))
    narrowed.push(form.get('scope'))
    return route.continue({ postData: form.toString() })
  }
  await context.route('**/oauth/par', narrow)
  await signIn(page)
  assert.ok(narrowed.length && !narrowed.some((scope) => /repo:|rpc:/.test(scope)), 'the first sign-in was not made with a smaller grant')
  await context.unroute('**/oauth/par', narrow)
  await page.evaluate(() => { for (const key of Object.keys(localStorage)) if (key.startsWith('garden:asked:')) localStorage.removeItem(key) })

  const visits = visitsToServer(page)
  await page.goto('about:blank')
  await page.goto(GARDEN)
  if (answer === 'yes') await consent(page)
  else {
    await page.waitForURL((url) => url.origin === PDS, { timeout: 30000 })
    await page.getByRole('button', { name: /Deny|Cancel|Reject/i }).first().click({ timeout: 30000 })
    await page.waitForURL((url) => url.origin === new URL(GARDEN).origin, { timeout: 30000 })
    await ready(page)
  }
  await page.reload()
  await ready(page)
  await toGardens(page)
  await page.locator('.garden-band').getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: 'New repository', exact: true }).click()
  const form = page.getByRole('form', { name: 'New repository' })
  await form.getByLabel('Name').fill('a-name')
  const missing = form.getByText('Not allowed at sign-in', { exact: true })
  if (answer === 'yes') await form.getByRole('button', { name: 'Create', exact: true, disabled: false }).waitFor({ timeout: 10000 })
  else await missing.waitFor({ timeout: 10000 })
  assert.equal(await missing.count(), answer === 'yes' ? 0 : 1)
  assert.equal(visits.length, 1, `the person was sent to their server ${visits.length} times: ${visits.join(', ')}`)
  await context.close()
})
