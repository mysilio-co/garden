import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'
import { serveTangled, serveTangledApi, declareRepositories, AGENT, COMMITS, FORK, ISSUES, KNOT, PROPOSED, SITE, oid } from './tangled-fixtures.mjs'

const SECOND = { key: '11', head: 'd4af700000000000000000000000000000000004' }
const headers = { 'access-control-allow-origin': '*' }
const json = (route, body) => route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify(body) })
const patchOf = (cid, ticket, head) => ({ uri: `at://${SITE.repoDid}/org.tangled.review.patch/${cid}`, cid, value: { $type: 'org.tangled.review.patch', ticket, base: oid(PROPOSED.base), head: oid(head), source: { repo: FORK.repoDid, branch: 'draft' }, createdAt: '2026-12-16T08:00:00Z' } })

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

const band = (p) => p.locator('.garden-band')
const preview = (p) => p.locator('iframe[title="Proposed site preview"]')
const approveButton = (p) => p.getByRole('button', { name: 'Approve', exact: true })

async function approved() {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  const site = { merged: [], second: false }
  await serveTangled(context)
  await serveTangledApi(context)
  await context.route('https://example.test/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><h1>Live site</h1>' }))
  await context.route(`${KNOT}/xrpc/org.tangled.git.listCommits**`, (route) => json(route, { commits: [...site.merged.map((hash) => ({ ...COMMITS[0], hash })), ...COMMITS] }))
  await context.route(`${KNOT}/xrpc/com.atproto.repo.listRecords**`, (route) => {
    const q = new URL(route.request().url()).searchParams
    if (!site.second || q.get('cursor')) return route.fallback()
    if (q.get('collection') === 'org.tangled.review.patch') return json(route, { records: [patchOf('bafypatch1', PROPOSED.key, PROPOSED.head), patchOf('bafypatch2', SECOND.key, SECOND.head)] })
    const first = ISSUES.find((t) => t.uri === PROPOSED.ticket)
    return json(route, { records: [first, { ...first, uri: first.uri.replace(/[^/]+$/, SECOND.key), cid: 'bafyticket11' }] })
  })
  await context.route((url) => url.href.startsWith(KNOT) && url.searchParams.get('ref') === SECOND.head, (route) => route.fallback({ url: route.request().url().replace(SECOND.head, PROPOSED.head) }))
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
  await band(p).getByRole('button', { name: 'Website', exact: true }).click()
  await preview(p).waitFor({ timeout: 15000 })
  await approveButton(p).click()
  await p.getByRole('status').filter({ hasText: /^Approved$/ }).waitFor({ timeout: 10000 })
  return { p, context, site }
}

test('a merged change is not offered again', async () => {
  const { p, context, site } = await approved()
  site.merged = [PROPOSED.head]
  await band(p).getByRole('button', { name: 'Content', exact: true }).click()
  const read = p.waitForResponse((r) => r.url().includes('listRecordVersions'))
  await band(p).getByRole('button', { name: 'Website', exact: true }).click()
  await read
  await p.locator('.builder-preview-status').filter({ hasNotText: 'Reading…' }).waitFor({ state: 'attached' })
  await p.waitForTimeout(1500)
  assert.equal(await preview(p).count(), 0, 'the merged change is previewed as proposed')
  assert.equal(await approveButton(p).count(), 0, 'the merged change can be approved again')
  await context.close()
})

test('the next proposal shows after Approved, without leaving the page', async () => {
  const { p, context, site } = await approved()
  site.merged = [PROPOSED.head]
  site.second = true
  const shown = await approveButton(p).waitFor({ timeout: 25000 }).then(() => true, () => false)
  assert.ok(shown, 'the next proposal did not show within 25 seconds')
  assert.equal(await preview(p).count(), 1)
  await context.close()
})

test('Approved stays while the knot has yet to show the merge', async () => {
  const { p, context } = await approved()
  await p.waitForResponse((r) => r.url().includes('listRecordVersions'), { timeout: 25000 }).catch(() => {})
  await p.waitForTimeout(1500)
  assert.equal(await p.locator('.builder-preview-status').textContent(), 'Approved')
  assert.equal(await approveButton(p).count(), 0)
  await context.close()
})
