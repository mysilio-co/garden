import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'
import { serveTangled, serveTangledApi, declareRepositories, AGENT, FORK, SITE, PROPOSED, OWNER } from './tangled-fixtures.mjs'

const MAIN_HEAD = 'c0ffee0000000000000000000000000000000002'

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

test("Approve merges the shown version from the agent's copy into the branch head read for the preview, with a push token for the hosted knot", async () => {
  const { page, context, merges } = await builder()
  await page.getByRole('button', { name: 'Approve', exact: true }).click()
  await page.getByRole('status').filter({ hasText: /^Approved$/ }).waitFor({ timeout: 10000 })
  assert.equal(merges.length, 1, `${merges.length} merge calls`)
  assert.equal(new URL(merges[0].url).pathname, '/xrpc/org.tangled.temp.git.mergeCommit')
  assert.equal(merges[0].authorization, 'Bearer harness-token did:web:knot1.tangled.sh#tangled_knot org.tangled.git.receivePack')
  assert.deepEqual(merges[0].body.target, { $type: 'org.tangled.temp.git.mergeCommit#target', repo: SITE.repoDid, branch: 'main', commit: MAIN_HEAD })
  assert.deepEqual(merges[0].body.source, { $type: 'org.tangled.temp.git.mergeCommit#source', repo: FORK.repoDid, commit: PROPOSED.head })
  assert.equal(merges[0].body.style.$type, 'org.tangled.temp.git.mergeCommit#mergeStyleMerge')
  await context.close()
})

test('when the merge is refused, Garden says so in a few words, links to the change on Tangled, and stays on the preview', async () => {
  const { page, context, merges } = await builder({ mergeFails: true })
  await page.getByRole('button', { name: 'Approve', exact: true }).click()
  const link = page.getByRole('link', { name: 'Open on Tangled', exact: true })
  await link.waitFor({ timeout: 10000 })
  assert.equal(merges.length, 1)
  assert.match(await page.locator('.builder-preview-status').textContent(), /^Not approved: /)
  const clipped = await page.locator('.builder-preview-status').evaluate((el) => el.scrollWidth > el.clientWidth + 1)
  assert.equal(clipped, false, 'the refusal is cut off')
  assert.equal(await link.getAttribute('href'), `https://tangled.org/${OWNER}/${SITE.name}/pulls/3`)
  assert.equal(await page.getByRole('group', { name: 'Site' }).getByRole('button', { name: 'Proposed', exact: true }).getAttribute('aria-pressed'), 'true')
  await context.close()
})
