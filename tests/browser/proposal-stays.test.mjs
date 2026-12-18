import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'
import { serveTangled, serveTangledApi, declareRepositories, AGENT, FORK, KNOT, PROPOSED, SITE, oid } from './tangled-fixtures.mjs'

const NEWER_HEAD = 'c0ffee00000000000000000000000000000000aa'
const NEWER_PAGE = '<!doctype html><html><head><title>Field notes</title></head><body><h1>A newer version</h1></body></html>'
const ONE_REFRESH_MS = 18000

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

const band = (p) => p.locator('.garden-band')
const preview = (p) => p.locator('iframe[title="Proposed site preview"]')
const heading = (p) => p.frameLocator('iframe[title="Proposed site preview"]').locator('h1').innerText()
const patch = (key, head, createdAt) => ({ uri: `at://${SITE.repoDid}/org.tangled.review.patch/${key}`, cid: key, value: { $type: 'org.tangled.review.patch', ticket: PROPOSED.key, base: oid(PROPOSED.base), head: oid(head), source: { repo: FORK.repoDid, branch: 'draft' }, createdAt } })
const FIRST = patch('bafypatch1', PROPOSED.head, '2026-12-16T08:00:00Z')
const NEWER = patch('bafypatch2', NEWER_HEAD, '2026-12-16T09:00:00Z')

async function website(knot) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  await serveTangled(context)
  const merges = await serveTangledApi(context)
  await context.route('https://example.test/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><h1>Live site</h1>' }))
  await context.route(`${KNOT}/xrpc/**`, (route) => {
    const url = new URL(route.request().url())
    if (url.searchParams.get('collection') === 'org.tangled.review.patch') {
      knot.reads++
      if (knot.down) { knot.refused++; return route.abort('connectionrefused') }
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ records: url.searchParams.get('cursor') ? [] : knot.patches }) })
    }
    if (url.searchParams.get('ref') !== NEWER_HEAD) return route.fallback()
    if (url.pathname.endsWith('getBlob') && url.searchParams.get('path') === 'index.html') return route.fulfill({ status: 200, contentType: 'application/octet-stream', headers: { 'access-control-allow-origin': '*' }, body: NEWER_PAGE })
    url.searchParams.set('ref', PROPOSED.head)
    return route.fallback({ url: url.href })
  })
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
  await band(p).getByRole('button', { name: 'Website', exact: true }).click()
  return { p, context, merges }
}

test('a newer version does not replace the preview on screen, and Approve asks for review instead of merging it', async () => {
  const knot = { patches: [FIRST], down: false, reads: 0, refused: 0 }
  const { p, context, merges } = await website(knot)
  await preview(p).waitFor({ timeout: 15000 })
  assert.equal(await heading(p), 'Field notes')
  await preview(p).evaluate((el) => { el.dataset.seen = 'yes' })
  knot.patches = [FIRST, NEWER]
  await p.waitForTimeout(ONE_REFRESH_MS)
  assert.equal(await preview(p).getAttribute('data-seen'), 'yes', 'the preview was replaced')
  assert.equal(await heading(p), 'Field notes')
  await p.getByRole('button', { name: 'Approve', exact: true }).click()
  await p.getByRole('status').filter({ hasText: 'Changed. Review it again.' }).waitFor({ timeout: 10000 })
  assert.equal(merges.length, 0, 'a version nobody had seen was merged')
  assert.equal(await heading(p), 'A newer version')
  await context.close()
})

test('a message being typed is kept, with the cursor in it, when a proposal arrives', async () => {
  const knot = { patches: [], down: false, reads: 0, refused: 0 }
  const { p, context } = await website(knot)
  const message = p.getByLabel('Message', { exact: true })
  await message.click()
  await p.keyboard.type('Make the header')
  knot.patches = [FIRST]
  await preview(p).waitFor({ timeout: 25000 })
  await p.keyboard.type(' a deeper rust.')
  assert.equal(await message.inputValue(), 'Make the header a deeper rust.')
  await context.close()
})

test('a read that fails once does not stop a later proposal from showing', async () => {
  const knot = { patches: [], down: false, reads: 0, refused: 0 }
  const { p, context } = await website(knot)
  await p.getByLabel('Message', { exact: true }).waitFor()
  const deadline = Date.now() + 10000
  while (!knot.reads && Date.now() < deadline) await p.waitForTimeout(50)
  await p.waitForTimeout(1000)
  assert.equal(await preview(p).count(), 0)
  knot.down = true
  while (!knot.refused && Date.now() < deadline + 25000) await p.waitForTimeout(100)
  assert.ok(knot.refused, 'Garden never read the proposals again')
  await p.waitForTimeout(500)
  knot.down = false
  knot.patches = [FIRST]
  await preview(p).waitFor({ timeout: 25000 })
  await context.close()
})
