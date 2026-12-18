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
  const res = await fetch(`${base}/xrpc/${nsid}?${new URLSearchParams(params)}`)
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

async function newRepository(page) {
  const form = page.getByRole('form', { name: 'New repository' })
  const domain = page.getByLabel('Domain', { exact: true })
  const create = form.getByRole('button', { name: 'Create', exact: true })
  const ask = form.getByRole('button', { name: 'Continue to your server', exact: true })
  for (let asked = 0; asked < 2; asked++) {
    await domain.waitFor({ timeout: 30000 })
    if (await domain.inputValue() !== DOMAIN) { await domain.fill(DOMAIN); await domain.blur() }
    await page.getByRole('button', { name: 'New repository', exact: true }).click()
    await create.or(ask).waitFor({ timeout: 30000 })
    if (await create.isVisible()) break
    await ask.click()
    await consent(page)
  }
  await create.click()
  await form.waitFor({ state: 'detached', timeout: 60000 })
  return (await recordOf(PDS, PERSON_HANDLE, 'org.tangled.repo.declaration', DOMAIN)).repo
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

  await page.goto(GARDEN)
  await page.getByPlaceholder('you.bsky.social').fill(PERSON_HANDLE)
  await page.getByRole('button', { name: /Next/ }).click()
  await consent(page)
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
  await page.locator('.chat-mine').filter({ hasText: WORDS }).waitFor({ timeout: 30000 })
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
  await context.close()
})
