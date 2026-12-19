import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'
import { serveTangled, serveHostedTangled, HOSTED_KNOT, HOSTED_SPINDLE, NEW_REPO_DID, OWNER } from './tangled-fixtures.mjs'

const DOMAIN = 'example.test'
const STARTER = 'did:plc:sitestarterrepoxxxxxxxxxx'

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

async function settings({ createFails = false, seed, query = '' } = {}) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  await serveTangled(context)
  const hosted = await serveHostedTangled(context, { createFails })
  const page = await context.newPage()
  await page.goto(`${server.url}/harness${query}`)
  await ready(page)
  if (seed) await page.evaluate(seed)
  await toGardens(page)
  await page.locator('.garden-band').getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Domain', { exact: true }).fill(DOMAIN)
  await page.getByLabel('Domain', { exact: true }).blur()
  return { page, context, hosted }
}

const form = (page, name) => page.getByRole('form', { name })
const pdsCalls = (page, part) => page.evaluate((p) => window.harnessCalls.filter((c) => c.path.includes(p)), part)
const xrpc = (entry) => new URL(entry.url).pathname.replace('/xrpc/', '')

async function createRepository(page, name = DOMAIN, { submit = true } = {}) {
  await page.getByRole('button', { name: 'New repository', exact: true }).click()
  const f = form(page, 'New repository')
  assert.equal(await f.getByLabel('Name').inputValue(), DOMAIN, 'Name is not filled with the domain')
  if (name !== DOMAIN) await f.getByLabel('Name').fill(name)
  if (submit) await f.getByRole('button', { name: 'Create', exact: true }).click()
}

test("New repository makes it on the hosted knot with the hosted spindle, by the person's own token, then declares it in their account", async () => {
  const { page, context, hosted } = await settings()
  await createRepository(page)
  await form(page, 'New repository').waitFor({ state: 'detached', timeout: 10000 })
  const create = hosted.find((e) => xrpc(e) === 'org.tangled.repo.createRepo')
  assert.ok(create, 'createRepo was not called on the hosted knot')
  assert.ok(create.url.startsWith(HOSTED_KNOT))
  assert.equal(create.method, 'POST')
  assert.equal(create.authorization, 'Bearer harness-token did:web:knot1.tangled.sh#tangled_knot org.tangled.repo.createRepo')
  assert.equal(create.body.name, DOMAIN)
  assert.equal(create.body.spindle, 'did:web:spindle.tangled.network')
  const declared = await page.evaluate(([owner, name]) => window.harnessRepo.get(`at://${owner}/org.tangled.repo.declaration/${name}`)?.value, [OWNER, DOMAIN])
  assert.equal(declared?.repo, NEW_REPO_DID, 'the declaration does not name the new repository')
  assert.equal(await page.getByLabel('Repository').evaluate((s) => s.selectedOptions[0]?.textContent), DOMAIN, 'the new repository is not the garden\'s repository')
  await context.close()
})

test('when the knot refuses, nothing is declared and Garden says so', async () => {
  const { page, context } = await settings({ createFails: true })
  await createRepository(page)
  await form(page, 'New repository').getByRole('status').waitFor({ timeout: 10000 })
  assert.equal((await pdsCalls(page, 'com.atproto.repo.createRecord')).length, 0, 'a declaration was written for a repository the knot refused')
  await context.close()
})

test('when the declaration fails, the repository just made stays on the knot, named, and nothing is deleted', async () => {
  const seed = ([owner, name]) => {
    const uri = `at://${owner}/org.tangled.repo.declaration/${name}`
    window.harnessRepo.set(uri, { uri, value: { $type: 'org.tangled.repo.declaration', repo: 'did:plc:someotherrepositoryxxxx', createdAt: '2026-12-01T00:00:00Z' } })
    window.harnessKeep()
  }
  const { page, context, hosted } = await settings({ seed: `(${seed})(${JSON.stringify([OWNER, DOMAIN])})` })
  await createRepository(page)
  const status = form(page, 'New repository').getByRole('status')
  await status.waitFor({ timeout: 10000 })
  assert.match(await status.textContent(), new RegExp(`^${DOMAIN.replace(/\./g, '\\.')} is on knot1\\.tangled\\.sh but not declared in your account`))
  assert.equal(hosted.filter((e) => xrpc(e) === 'org.tangled.repo.deleteRepo').length, 0, 'the knot was asked to delete a repository')
  await context.close()
})

test('a name the knot would refuse is caught before anything is sent', async () => {
  const { page, context, hosted } = await settings()
  await createRepository(page, 'not a name/', { submit: false })
  const f = form(page, 'New repository')
  await f.getByRole('status').waitFor({ timeout: 5000 })
  assert.ok(await f.getByRole('button', { name: 'Create', exact: true }).isDisabled())
  await f.getByLabel('Name').press('Enter')
  await page.waitForTimeout(500)
  assert.equal(hosted.filter((e) => xrpc(e) === 'org.tangled.repo.createRepo').length, 0)
  await context.close()
})

test('a new repository brings no deploy secret form, and nothing goes to the spindle', async () => {
  const { page, context, hosted } = await settings()
  await createRepository(page)
  await form(page, 'New repository').waitFor({ state: 'detached', timeout: 10000 })
  await page.locator('.garden-band-chip', { hasText: DOMAIN }).waitFor({ timeout: 10000 })
  assert.equal(await page.getByText(/secret|token|deploy key/i).count(), 0)
  assert.equal(hosted.filter((e) => e.url.startsWith(HOSTED_SPINDLE)).length, 0)
  await context.close()
})

test('with a starter, New repository asks the knot to clone it, with main as the branch', async () => {
  const { page, context, hosted } = await settings({ query: `?starter=${STARTER}` })
  await createRepository(page)
  await form(page, 'New repository').waitFor({ state: 'detached', timeout: 10000 })
  const create = hosted.find((e) => xrpc(e) === 'org.tangled.repo.createRepo')
  assert.ok(create, 'createRepo was not called on the hosted knot')
  assert.deepEqual(create.body.source, { $type: 'org.tangled.repo.defs#sourceTangled', did: STARTER })
  assert.equal(create.body.defaultBranch, 'main')
  assert.equal(create.body.name, DOMAIN)
  await context.close()
})

test('without a starter, New repository sends no source, and main as the branch', async () => {
  const { page, context, hosted } = await settings()
  await createRepository(page)
  await form(page, 'New repository').waitFor({ state: 'detached', timeout: 10000 })
  const create = hosted.find((e) => xrpc(e) === 'org.tangled.repo.createRepo')
  assert.ok(create, 'createRepo was not called on the hosted knot')
  assert.equal('source' in create.body, false, 'a source was sent with no starter')
  assert.equal(create.body.defaultBranch, 'main')
  await context.close()
})
