import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'
import { serveTangled, serveTangledApi, declareRepositories, AGENT } from './tangled-fixtures.mjs'

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

const band = (p) => p.locator('.garden-band')
const preview = (p) => p.locator('iframe[title="Proposed site preview"]')
const patchReads = (seen) => seen.filter((r) => r.url.includes('org.tangled.review.patch')).length

async function websiteWithNoProposal() {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  const options = { noProposal: true }
  const seen = await serveTangled(context, options)
  await serveTangledApi(context)
  await context.route('https://example.test/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><h1>Live site</h1>' }))
  const p = await context.newPage()
  await p.goto(`${server.url}/harness?merge`)
  await ready(p)
  await declareRepositories(p)
  await toGardens(p)
  await band(p).getByRole('link', { name: 'Settings', exact: true }).click()
  await p.getByLabel('Domain', { exact: true }).fill('example.test')
  await p.getByLabel('Repository').selectOption({ label: 'site' })
  await p.getByLabel('Agent id').fill(AGENT)
  await p.getByRole('button', { name: 'Add', exact: true }).click()
  await p.getByRole('button', { name: `Remove ${AGENT}` }).waitFor()
  const before = patchReads(seen)
  await band(p).getByRole('button', { name: 'Website', exact: true }).click()
  const deadline = Date.now() + 10000
  while (patchReads(seen) === before && Date.now() < deadline) await p.waitForTimeout(50)
  assert.ok(patchReads(seen) > before, 'Website never read the proposals')
  await p.waitForTimeout(500)
  assert.equal(await preview(p).count(), 0, 'a proposal showed before there was one')
  options.noProposal = false
  return { p, context }
}

test('a proposal made while Website is open shows there without leaving the page', async () => {
  const { p, context } = await websiteWithNoProposal()
  const shown = await preview(p).waitFor({ timeout: 25000 }).then(() => true, () => false)
  assert.ok(shown, 'no preview 25 seconds after the proposal was made')
  await context.close()
})

test('a proposal made while Website is open shows after Content, then Website', async () => {
  const { p, context } = await websiteWithNoProposal()
  await band(p).getByRole('button', { name: 'Content', exact: true }).click()
  await band(p).getByRole('button', { name: 'Website', exact: true }).click()
  await preview(p).waitFor({ timeout: 15000 })
  assert.ok(await p.getByRole('button', { name: 'Approve', exact: true }).isVisible(), 'no Approve beside the proposal')
  await context.close()
})
