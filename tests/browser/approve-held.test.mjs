import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'
import { serveTangled, serveTangledApi, declareRepositories, AGENT, SITE, PROPOSED, KNOT, oid } from './tangled-fixtures.mjs'

const MAIN_HEAD = 'c0ffee0000000000000000000000000000000002'
const MOVED_HEAD = 'c0ffee00000000000000000000000000000000ff'

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

async function builder(options = {}) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  await serveTangled(context)
  const merges = await serveTangledApi(context, options)
  await context.route('https://example.test/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><h1>Live site</h1>' }))
  const page = await context.newPage()
  await page.goto(`${server.url}/harness?merge`)
  await ready(page)
  await declareRepositories(page)
  await toGardens(page)
  await page.locator('.garden-band').getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Domain', { exact: true }).fill('example.test')
  await page.getByLabel('Repository').selectOption({ label: 'site' })
  await page.getByLabel('Agent id').fill(AGENT)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.locator('.garden-band').getByRole('button', { name: 'Website', exact: true }).click()
  await page.locator('iframe[title="Proposed site preview"]').waitFor({ timeout: 15000 })
  return { page, context, merges }
}

const tokens = (page) => page.evaluate(() => window.harnessCalls.filter((c) => c.path.includes('getServiceAuth')).map((c) => new URL(c.path, 'http://x').searchParams.get('lxm')))

test('nothing merges, and no push token is asked for, until Approve is pressed', async () => {
  const { page, context, merges } = await builder()
  await page.waitForTimeout(1500)
  assert.equal(merges.length, 0, 'a merge call went out before Approve')
  assert.ok(!(await tokens(page)).includes('org.tangled.git.receivePack'), 'a push token was asked for before Approve')
  await page.getByRole('button', { name: 'Approve', exact: true }).click()
  await page.getByRole('status').filter({ hasText: /^Approved$/ }).waitFor({ timeout: 10000 })
  assert.equal((await tokens(page)).filter((l) => l === 'org.tangled.git.receivePack').length, 1)
  assert.equal(merges.length, 1)
  await context.close()
})

test('if the site moves on after the preview, Approve still names the version it was previewed against, so the merge cannot land on a site the person did not see', async () => {
  const { page, context, merges } = await builder()
  await context.route(`${KNOT}/xrpc/org.tangled.git.getBranch**`, (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ name: 'main', hash: MOVED_HEAD, oid: MOVED_HEAD }) }))
  await page.getByRole('button', { name: 'Approve', exact: true }).click()
  await page.getByRole('status').filter({ hasText: /^Approved$|Not approved|Changed/ }).waitFor({ timeout: 10000 })
  assert.equal(merges.length, 1, `${merges.length} merge calls`)
  assert.equal(merges[0].body.target.commit, MAIN_HEAD, `the merge named ${merges[0].body.target.commit}, not the version previewed against`)
  await context.close()
})

test('a proposal that changed after it was shown sends no merge and asks for review again', async () => {
  const { page, context, merges } = await builder()
  await context.route(`${KNOT}/xrpc/com.atproto.repo.listRecords**`, (route) => {
    const q = new URL(route.request().url()).searchParams
    if (q.get('collection') !== 'org.tangled.review.patch' || q.get('cursor')) return route.fallback()
    const patch = (cid, at) => ({ uri: `at://${SITE.repoDid}/org.tangled.review.patch/${cid}`, cid, value: { $type: 'org.tangled.review.patch', ticket: PROPOSED.key, base: oid(PROPOSED.base), head: oid(PROPOSED.head), source: { repo: PROPOSED.sourceRepo, branch: 'draft' }, createdAt: at } })
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ records: [patch('bafypatch1', '2026-12-16T08:00:00Z'), patch('bafypatch2', '2026-12-16T09:00:00Z')] }) })
  })
  await page.getByRole('button', { name: 'Approve', exact: true }).click()
  await page.getByRole('status').filter({ hasText: 'Changed. Review it again.' }).waitFor({ timeout: 5000 })
  assert.equal(merges.length, 0, 'a changed proposal was merged')
  assert.ok(!(await tokens(page)).includes('org.tangled.git.receivePack'), 'a push token was asked for a changed proposal')
  await context.close()
})

test('a merge that goes through shows no link to Tangled and no git words', async () => {
  const { page, context } = await builder()
  await page.getByRole('button', { name: 'Approve', exact: true }).click()
  await page.getByRole('status').filter({ hasText: /^Approved$/ }).waitFor({ timeout: 10000 })
  assert.equal(await page.getByRole('link', { name: 'Open on Tangled', exact: true }).count(), 0)
  assert.doesNotMatch(await page.getByRole('region', { name: 'Website builder' }).innerText(), /\b(issues?|pull requests?|branch(es)?|commits?|merged?|diffs?|patch(es)?)\b/i)
  await context.close()
})
