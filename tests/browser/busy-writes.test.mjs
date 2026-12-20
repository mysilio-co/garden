import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'
import { serveTangled, serveTangledApi, serveHostedTangled, declareRepositories, AGENT, HOSTED_KNOT } from './tangled-fixtures.mjs'

const NAME = 'example.test'
const CREATE = 'org.tangled.repo.createRepo'
const MERGE = 'org.tangled.temp.git.mergeCommit'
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

async function busy(context, method, status) {
  const gate = { busy: true, asked: [] }
  await context.route((url) => url.href.includes(method), (route) => {
    if (route.request().method() === 'OPTIONS' || !gate.busy) return route.fallback()
    gate.asked.push({ at: Date.now(), body: route.request().postData(), token: route.request().headers().authorization })
    return route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"error":"Busy","message":"Too many requests"}' })
  })
  return gate
}

const gaps = (asked) => asked.slice(1).map((a, i) => Math.round((a.at - asked[i].at) / 1000))

async function onProposal(page, band) {
  await declareRepositories(page)
  await toGardens(page)
  await band.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Domain', { exact: true }).fill(NAME)
  await page.getByLabel('Repository').selectOption({ label: 'site' })
  await page.getByLabel('Agent id').fill(AGENT)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: `Remove ${AGENT}` }).waitFor()
  await band.getByRole('button', { name: 'Website', exact: true }).click()
  await page.locator('iframe[title="Proposed site preview"]').waitFor({ timeout: 25000 })
}

async function onNewRepository(page, band) {
  await toGardens(page)
  await band.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Domain', { exact: true }).fill(NAME)
  await page.getByLabel('Domain', { exact: true }).blur()
  await page.getByRole('button', { name: 'New repository', exact: true }).click()
  return page.getByRole('form', { name: 'New repository' })
}

describe('a server that stays busy', { concurrency: 3 }, () => {
for (const status of [429, 503]) {
  test(`Approve gives up after five asks when Tangled stays busy (${status}), and a second press merges once`, async () => {
    let merges
    const { context, page, band } = await opened(async (c) => { await serveTangled(c, {}); merges = await serveTangledApi(c) }, '?merge')
    await onProposal(page, band)
    const gate = await busy(context, MERGE, status)
    const approve = page.getByRole('button', { name: 'Approve', exact: true })
    await approve.click()
    await page.getByRole('button', { name: 'Approving…', exact: true }).waitFor()
    assert.ok(await page.getByRole('button', { name: 'Approving…', exact: true }).isDisabled())
    await approve.waitFor({ timeout: 25000 })
    assert.match(await page.locator('.builder-preview-status').textContent(), /^Not approved: .*Too many requests/)
    assert.deepEqual(gaps(gate.asked), [1, 2, 4, 8])
    assert.equal(new Set(gate.asked.map((a) => a.body)).size, 1)
    assert.equal(merges.length, 0)
    gate.busy = false
    await approve.click()
    await page.getByRole('status').filter({ hasText: /^Approved$/ }).waitFor({ timeout: 10000 })
    assert.equal(merges.length, 1)
    await context.close()
  })

  test(`New repository gives up after five asks when the knot stays busy (${status}), keeps the form, and a second press makes one`, async () => {
    let hosted
    const { context, page, band } = await opened(async (c) => { await serveTangled(c); hosted = await serveHostedTangled(c) })
    const form = await onNewRepository(page, band)
    await form.getByLabel('Description').fill('kept words')
    const gate = await busy(context, CREATE, status)
    await form.getByRole('button', { name: 'Create', exact: true }).click()
    await form.getByRole('button', { name: 'Creating…', exact: true }).waitFor()
    await form.getByRole('button', { name: 'Create', exact: true }).waitFor({ timeout: 25000 })
    assert.match(await form.innerText(), /Too many requests/i)
    assert.equal(await form.getByLabel('Description').inputValue(), 'kept words')
    assert.deepEqual(gaps(gate.asked), [1, 2, 4, 8])
    gate.busy = false
    await form.getByRole('button', { name: 'Create', exact: true }).click()
    await form.waitFor({ state: 'detached', timeout: 10000 })
    assert.equal(hosted.filter((e) => e.url.includes(CREATE)).length, 1)
    await context.close()
  })
}

test('Cancel while the knot is busy makes no repository', async () => {
  let hosted
  const { context, page, band } = await opened(async (c) => { await serveTangled(c); hosted = await serveHostedTangled(c) })
  const form = await onNewRepository(page, band)
  const gate = await busy(context, CREATE, 429)
  await form.getByRole('button', { name: 'Create', exact: true }).click()
  const deadline = Date.now() + 10000
  while (!gate.asked.length && Date.now() < deadline) await page.waitForTimeout(20)
  assert.equal(gate.asked.length, 1)
  await form.getByRole('button', { name: 'Cancel', exact: true }).click()
  await form.waitFor({ state: 'detached' })
  gate.busy = false
  await page.waitForTimeout(4000)
  assert.equal(hosted.filter((e) => e.url.includes(CREATE)).length, 0, 'a repository was made after Cancel')
  await context.close()
})
})
