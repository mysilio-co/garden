import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'
import { serveTangled, serveTangledApi, serveHostedTangled, declareRepositories, AGENT, HOSTED_KNOT, NEW_REPO_DID, OWNER } from './tangled-fixtures.mjs'

const NAME = 'example.test'
const BUSY = { status: 429, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"error":"RateLimitExceeded","message":"Too many pre-authentication requests, please retry shortly"}' }
let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

async function opened(serveKnot, query = '') {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  await serveKnot(context)
  await context.route('https://example.test/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><h1>Live site</h1>' }))
  const page = await context.newPage()
  await page.goto(`${server.url}/harness${query}`)
  await ready(page)
  return { context, page, band: page.locator('.garden-band') }
}

async function busyForASecond(context, matches) {
  const refused = []
  const until = Date.now() + 1000
  await context.route((url) => matches(url.href), (route) => {
    if (Date.now() > until || route.request().method() === 'OPTIONS') return route.fallback()
    refused.push(route.request().url())
    return route.fulfill(BUSY)
  })
  return refused
}

async function settingsFor(page, band, repository) {
  await toGardens(page)
  await band.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Domain', { exact: true }).fill(NAME)
  await page.getByLabel('Repository').selectOption({ label: repository })
}

test('an empty repository still gets its first commit when the knot is busy for a second', async () => {
  let hosted
  const { context, page, band } = await opened(async (c) => { await serveTangled(c); hosted = await serveHostedTangled(c, { emptyRepository: NAME }) })
  await page.evaluate(([owner, name, repo]) => {
    const uri = `at://${owner}/org.tangled.repo.declaration/${name}`
    window.harnessRepo.set(uri, { uri, value: { $type: 'org.tangled.repo.declaration', repo, createdAt: '2026-12-01T00:00:00Z' } })
    window.harnessKeep()
  }, [OWNER, NAME, NEW_REPO_DID])
  await settingsFor(page, band, NAME)
  const refused = await busyForASecond(context, (url) => url.startsWith(HOSTED_KNOT) && url.includes('org.tangled.git.listBranches'))
  await band.getByRole('button', { name: 'Website', exact: true }).click()
  const pushes = () => hosted.filter((e) => decodeURIComponent(e.url).endsWith(`/${NEW_REPO_DID}/git-receive-pack`)).length
  const deadline = Date.now() + 25000
  while (!pushes() && Date.now() < deadline) await page.waitForTimeout(100)
  assert.ok(refused.length > 0, 'the knot was never busy, so this shows nothing')
  assert.equal(pushes(), 1, `no first commit 25 seconds after the knot was busy; Website says: ${(await band.innerText()).replace(/\s+/g, ' ')}`)
  await context.close()
})

test('a proposal still shows when the knot is busy for a second', async () => {
  const { context, page, band } = await opened(async (c) => { await serveTangled(c, {}); await serveTangledApi(c) }, '?merge')
  await declareRepositories(page)
  await settingsFor(page, band, 'site')
  await page.getByLabel('Agent id').fill(AGENT)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: `Remove ${AGENT}` }).waitFor()
  await page.waitForTimeout(1000)
  const refused = await busyForASecond(context, (url) => url.includes('org.tangled.review.patch'))
  await band.getByRole('button', { name: 'Website', exact: true }).click()
  const shown = await page.locator('iframe[title="Proposed site preview"]').waitFor({ timeout: 25000 }).then(() => true, () => false)
  assert.ok(refused.length > 0, 'the knot was never busy, so this shows nothing')
  assert.ok(shown, `no proposal 25 seconds after the knot was busy; the page says: ${(await page.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 300)}`)
  await context.close()
})

test('Approve still merges, once, when Tangled is busy for a second', async () => {
  let merges
  const { context, page, band } = await opened(async (c) => { await serveTangled(c, {}); merges = await serveTangledApi(c) }, '?merge')
  await declareRepositories(page)
  await settingsFor(page, band, 'site')
  await page.getByLabel('Agent id').fill(AGENT)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: `Remove ${AGENT}` }).waitFor()
  await band.getByRole('button', { name: 'Website', exact: true }).click()
  await page.locator('iframe[title="Proposed site preview"]').waitFor({ timeout: 25000 })
  const refused = await busyForASecond(context, (url) => url.includes('org.tangled.temp.git.mergeCommit'))
  await page.getByRole('button', { name: 'Approve', exact: true }).click()
  const approved = await page.getByRole('status').filter({ hasText: /^Approved$/ }).waitFor({ timeout: 25000 }).then(() => true, () => false)
  assert.ok(refused.length > 0, 'Tangled was never busy, so this shows nothing')
  assert.ok(approved, `not approved; the page says: ${await page.locator('.builder-preview-status').textContent()}`)
  assert.equal(merges.length, 1)
  await context.close()
})

test('New repository still makes it, once, when the knot is busy for a second', async () => {
  let hosted
  const { context, page, band } = await opened(async (c) => { await serveTangled(c); hosted = await serveHostedTangled(c) })
  await toGardens(page)
  await band.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Domain', { exact: true }).fill(NAME)
  await page.getByLabel('Domain', { exact: true }).blur()
  await page.getByRole('button', { name: 'New repository', exact: true }).click()
  const form = page.getByRole('form', { name: 'New repository' })
  const refused = await busyForASecond(context, (url) => url.startsWith(HOSTED_KNOT) && url.includes('org.tangled.repo.createRepo'))
  await form.getByRole('button', { name: 'Create', exact: true }).click()
  const made = await form.waitFor({ state: 'detached', timeout: 25000 }).then(() => true, () => false)
  assert.ok(refused.length > 0, 'the knot was never busy, so this shows nothing')
  assert.ok(made, 'the form is still open, so no repository was made')
  assert.equal(hosted.filter((e) => e.url.includes('org.tangled.repo.createRepo')).length, 1)
  await context.close()
})

test('after Cancel while the knot is busy, the form opened again is clean and makes one repository', async () => {
  let hosted
  const { context, page, band } = await opened(async (c) => { await serveTangled(c); hosted = await serveHostedTangled(c) })
  await toGardens(page)
  await band.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Domain', { exact: true }).fill(NAME)
  await page.getByLabel('Domain', { exact: true }).blur()
  const form = page.getByRole('form', { name: 'New repository' })
  const open = () => page.getByRole('button', { name: 'New repository', exact: true }).click()
  const create = (url) => url.startsWith(HOSTED_KNOT) && url.includes('org.tangled.repo.createRepo')
  await open()
  const refused = await busyForASecond(context, create)
  await Promise.all([page.waitForResponse((r) => create(r.url()) && r.status() === 429), form.getByRole('button', { name: 'Create', exact: true }).click()])
  await form.getByRole('button', { name: 'Cancel', exact: true }).click()
  await open()
  await page.waitForTimeout(2500)
  assert.equal(refused.length, 1)
  assert.ok(await form.isVisible(), 'the cancelled attempt closed the form opened after it')
  assert.equal(await form.getByRole('status').count(), 0, 'the cancelled attempt left its message')
  await form.getByRole('button', { name: 'Create', exact: true }).click()
  await form.waitFor({ state: 'detached', timeout: 10000 })
  assert.equal(hosted.filter((e) => create(e.url)).length, 1)
  await context.close()
})
