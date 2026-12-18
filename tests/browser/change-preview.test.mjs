import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'
import { serveTangled, declareRepositories, PROPOSED, SITE, KNOT, AGENT, FORK, OTHER_OWNER, DISPUTED, oid } from './tangled-fixtures.mjs'

const POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:"
const DOMAIN = 'example.test'

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

async function builder({ noProposal = false, domain = true, siteAnswers = true, viewport = { width: 1360, height: 768 }, agents = [AGENT], ticketEditor, patchSource } = {}) {
  const context = await browser.newContext({ viewport })
  const seen = await serveTangled(context, { noProposal, ticketEditor, patchSource })
  await context.route(`https://${DOMAIN}/**`, (route) => siteAnswers ? route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><h1>Live site</h1>' }) : route.abort('namenotresolved'))
  const requests = []
  const page = await context.newPage()
  page.on('request', (r) => requests.push({ url: r.url(), frame: r.frame()?.name?.() ?? '', fromPreview: r.frame() !== page.mainFrame() && r.frame()?.url?.() === 'about:srcdoc' }))
  await page.goto(`${server.url}/harness`)
  await ready(page)
  await declareRepositories(page)
  await toGardens(page)
  await page.locator('.garden-band').getByRole('link', { name: 'Settings', exact: true }).click()
  if (domain) {
    await page.getByLabel('Domain', { exact: true }).fill(DOMAIN)
    await page.getByLabel('Domain', { exact: true }).blur()
  }
  await page.getByLabel('Repository').selectOption({ label: 'site' })
  for (const agent of agents) {
    await page.getByLabel('Agent id').fill(agent)
    await page.getByRole('button', { name: 'Add', exact: true }).click()
  }
  await page.locator('.garden-band').getByRole('button', { name: 'Website', exact: true }).click()
  await page.getByRole('region', { name: 'Website builder' }).waitFor()
  return { page, context, seen, requests }
}

const frameEl = (page) => page.locator('iframe[title="Proposed site preview"]')
const frame = (page) => page.frameLocator('iframe[title="Proposed site preview"]')
const siteSwitch = (page, name) => page.getByRole('group', { name: 'Site' }).getByRole('button', { name, exact: true })
const approvals = (page) => page.evaluate(() => window.harnessCalls.filter((c) => c.path === 'harness.approve').map((c) => c.body))

test('a proposed change shows first, in a frame that runs nothing: an empty sandbox and the no-fetch policy first in the page', async () => {
  const { page, context } = await builder()
  await frameEl(page).waitFor({ timeout: 15000 })
  assert.equal(await siteSwitch(page, 'Proposed').getAttribute('aria-pressed'), 'true')
  assert.equal(await frameEl(page).getAttribute('sandbox'), '')
  const doc = await frameEl(page).getAttribute('srcdoc')
  assert.match(doc, /^<!doctype html>/i)
  const head = doc.slice(0, doc.search(/<title|<style|<link|<script/i) === -1 ? 600 : doc.search(/<title|<style|<link|<script/i))
  assert.match(head, /<meta charset="utf-8">/i)
  assert.ok(head.includes(`content="${POLICY}"`), `the policy isn't in the head before anything else: ${head}`)
  assert.doesNotMatch(doc, /<script/i, 'a script tag reached the preview')
  await frame(page).getByRole('heading', { name: 'Walk on the ridge' }).waitFor()
  await context.close()
})

test("the preview reads the proposal's files at its exact version from the agent's copy, never by branch name", async () => {
  const { page, context, seen } = await builder()
  await frameEl(page).waitFor({ timeout: 15000 })
  const reads = seen.filter((s) => /org\.tangled\.git\.(getTree|getBlob)/.test(s.url)).map((s) => new URL(s.url).searchParams)
  assert.ok(reads.length > 0, 'no file reads')
  for (const q of reads) {
    assert.equal(q.get('ref'), PROPOSED.head, `a read used ref ${q.get('ref')}`)
    assert.equal(q.get('repo'), FORK.repoDid)
  }
  await context.close()
})

test("the proposed site's styles and image show, its script doesn't run, and the frame fetches nothing", async () => {
  const { page, context, requests } = await builder()
  await frameEl(page).waitFor({ timeout: 15000 })
  await frame(page).getByRole('heading', { name: 'Field notes' }).waitFor()
  const header = frame(page).locator('header')
  assert.equal(await header.evaluate((h) => getComputedStyle(h).backgroundColor), 'rgb(181, 101, 43)')
  assert.match(await frame(page).locator('header img').getAttribute('src'), /^data:image\/png;base64,/)
  const doc = await frameEl(page).getAttribute('srcdoc')
  assert.match(doc, /<title>Field notes<\/title>/)
  assert.doesNotMatch(doc, /document\.title = "ran"/)
  await page.waitForTimeout(500)
  assert.deepEqual(requests.filter((r) => r.fromPreview).map((r) => r.url), [], 'the preview frame made requests')
  assert.equal(requests.filter((r) => /example\.org/.test(r.url)).length, 0, 'something reached the external link')
  await context.close()
})

test("the proposal's other pages open from the Page list, and its links lead nowhere outside", async () => {
  const { page, context } = await builder()
  await frameEl(page).waitFor({ timeout: 15000 })
  const links = await frame(page).locator('a').evaluateAll((as) => as.map((a) => ({ text: a.textContent, href: a.getAttribute('href') })))
  assert.ok(links.length >= 2)
  assert.ok(links.every((l) => l.href === null), `a link kept an address: ${JSON.stringify(links)}`)
  await page.getByLabel('Page').selectOption({ label: 'about/index.html' })
  await frame(page).getByText('Walks, by season.').waitFor({ timeout: 10000 })
  await context.close()
})

test('Live shows the live site, and Proposed brings the change back', async () => {
  const { page, context } = await builder()
  await frameEl(page).waitFor({ timeout: 15000 })
  await siteSwitch(page, 'Live').click()
  await page.frameLocator(`iframe[title="${DOMAIN} preview"]`).getByRole('heading', { name: 'Live site' }).waitFor()
  assert.equal(await frameEl(page).count(), 0)
  await siteSwitch(page, 'Proposed').click()
  await frame(page).getByRole('heading', { name: 'Walk on the ridge' }).waitFor()
  await context.close()
})

test('Approve sends exactly the version previewed, then says it is approved and keeps showing that version, not the site address', async () => {
  const { page, context } = await builder()
  await frameEl(page).waitFor({ timeout: 15000 })
  await page.getByRole('button', { name: 'Approve', exact: true }).click()
  await page.getByRole('status').filter({ hasText: /^Approved$/ }).waitFor({ timeout: 5000 })
  const sent = await approvals(page)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].head, PROPOSED.head)
  assert.equal(sent[0].ticket, PROPOSED.ticket)
  await page.waitForTimeout(500)
  await frame(page).getByRole('heading', { name: 'Walk on the ridge' }).waitFor({ timeout: 5000 })
  assert.equal(await page.locator(`iframe[title="${DOMAIN} preview"]`).count(), 0, 'the frame switched to the site address')
  assert.equal(await page.getByRole('button', { name: 'Approve', exact: true }).count(), 0, 'Approve is still offered')
  assert.equal(await page.getByRole('status').filter({ hasText: /^Approved$/ }).count(), 1)
  await context.close()
})

test('a proposal that changed after it was shown is not approved; Garden asks for it to be reviewed again', async () => {
  const { page, context } = await builder()
  await frameEl(page).waitFor({ timeout: 15000 })
  await context.route(`${KNOT}/xrpc/com.atproto.repo.listRecords**`, (route) => {
    const q = new URL(route.request().url()).searchParams
    if (q.get('collection') !== 'org.tangled.review.patch' || q.get('cursor')) return route.fallback()
    const patch = (cid, head, at) => ({ uri: `at://${SITE.repoDid}/org.tangled.review.patch/${cid}`, cid, value: { $type: 'org.tangled.review.patch', ticket: PROPOSED.key, base: oid(PROPOSED.base), head: oid(head), source: { repo: FORK.repoDid, branch: 'draft' }, createdAt: at } })
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ records: [patch('bafypatch1', PROPOSED.head, '2026-12-16T08:00:00Z'), patch('bafypatch2', PROPOSED.head, '2026-12-16T09:00:00Z')] }) })
  })
  await page.getByRole('button', { name: 'Approve', exact: true }).click()
  await page.getByRole('status').filter({ hasText: 'Changed. Review it again.' }).waitFor({ timeout: 5000 })
  assert.deepEqual(await approvals(page), [], 'a changed proposal was approved')
  await context.close()
})

test('with nothing proposed and no site answering at the domain, the frame shows the empty state, never the address', async () => {
  const { page, context } = await builder({ noProposal: true, siteAnswers: false })
  await page.locator('.builder-empty').waitFor({ timeout: 15000 })
  await page.waitForTimeout(1000)
  assert.equal(await page.locator('iframe').count(), 0, 'a frame was opened on an address that answers nothing')
  assert.equal(await page.getByRole('button', { name: 'Approve', exact: true }).count(), 0)
  await context.close()
})

test('with nothing proposed there is no Proposed, Live or Approve, only the live site', async () => {
  const { page, context } = await builder({ noProposal: true })
  await page.frameLocator(`iframe[title="${DOMAIN} preview"]`).getByRole('heading', { name: 'Live site' }).waitFor({ timeout: 15000 })
  assert.equal(await page.getByRole('group', { name: 'Site' }).count(), 0)
  assert.equal(await page.getByRole('button', { name: 'Approve', exact: true }).count(), 0)
  assert.equal(await frameEl(page).count(), 0)
  await context.close()
})

test('nothing in the builder says issue, pull request, branch, commit or merge', async () => {
  const { page, context } = await builder()
  await frameEl(page).waitFor({ timeout: 15000 })
  const words = /\b(issues?|pull requests?|PRs?|branch(es)?|commits?|merges?|diffs?|patch(es)?)\b/i
  const text = await page.getByRole('region', { name: 'Website builder' }).innerText()
  assert.doesNotMatch(text, words)
  const titles = await page.getByRole('region', { name: 'Website builder' }).locator('[title],[aria-label]').evaluateAll((els) => els.map((e) => `${e.getAttribute('title') ?? ''} ${e.getAttribute('aria-label') ?? ''}`).join(' '))
  assert.doesNotMatch(titles, words)
  await context.close()
})

test("a change is shown only when one of the garden's agents last edited it and it comes from that agent's own copy", async () => {
  for (const [why, options] of [
    ['another account edited the request', { ticketEditor: OTHER_OWNER }],
    ["the change comes from another account's copy", { patchSource: DISPUTED.repoDid }],
    ['the garden lists no agent', { agents: [] }],
  ]) {
    const { page, context } = await builder(options)
    await page.waitForTimeout(2000)
    assert.equal(await frameEl(page).count(), 0, `a proposal showed when ${why}`)
    assert.equal(await page.getByRole('button', { name: 'Approve', exact: true }).count(), 0, `Approve showed when ${why}`)
    await context.close()
  }
})
