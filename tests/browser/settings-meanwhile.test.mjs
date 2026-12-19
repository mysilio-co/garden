import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'
import { AGENT, HOSTED_KNOT, serveTangled, serveHostedTangled } from './tangled-fixtures.mjs'

const DOMAIN = 'example.test'
const HANDLE = 'builder.agent.test'

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

function gate() {
  let open
  const opened = new Promise((resolve) => { open = resolve })
  return { open, opened }
}

async function settings() {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  await serveTangled(context, { agentHandle: HANDLE })
  await serveHostedTangled(context)
  const repository = gate(), handle = gate()
  await context.route(`${HOSTED_KNOT}/xrpc/org.tangled.repo.createRepo`, async (route) => { await repository.opened; await route.fallback() })
  await context.route('https://bsky.social/xrpc/com.atproto.identity.resolveHandle?*', async (route) => { await handle.opened; await route.fallback() })
  const page = await context.newPage()
  await page.goto(`${server.url}/harness`)
  await ready(page)
  await toGardens(page)
  await page.locator('.garden-band').getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Domain', { exact: true }).fill(DOMAIN)
  await page.getByLabel('Domain', { exact: true }).blur()
  return { page, context, repository, handle }
}

async function pressAdd(page) {
  await page.getByLabel('Agent id').fill(HANDLE)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: 'Adding…', exact: true }).waitFor({ timeout: 10000 })
}
const added = (page) => page.getByRole('button', { name: `Remove ${AGENT}`, exact: true }).waitFor({ timeout: 10000 })
const chosenRepository = (page) => page.getByLabel('Repository', { exact: true }).evaluate((s) => s.selectedOptions[0]?.textContent ?? '')

test('a repository made while an agent is being added stays the garden\'s repository', async () => {
  const { page, context, repository, handle } = await settings()
  const form = page.getByRole('form', { name: 'New repository' })
  await page.getByRole('button', { name: 'New repository', exact: true }).click()
  await form.getByRole('button', { name: 'Create', exact: true }).click()
  await form.getByRole('button', { name: 'Creating…', exact: true }).waitFor({ timeout: 10000 })
  await pressAdd(page)
  repository.open()
  await form.waitFor({ state: 'detached', timeout: 10000 })
  await page.waitForFunction((name) => document.querySelector('#garden-repository')?.selectedOptions[0]?.textContent === name, DOMAIN, { timeout: 10000 })
  handle.open()
  await added(page)
  assert.equal(await chosenRepository(page), DOMAIN, 'adding the agent took the new repository away')
  await context.close()
})

test('a domain typed while an agent is being added stays', async () => {
  const { page, context, handle } = await settings()
  const domain = page.getByLabel('Domain', { exact: true })
  await pressAdd(page)
  await domain.fill('other.test')
  await domain.blur()
  handle.open()
  await added(page)
  assert.equal(await domain.inputValue(), 'other.test', 'adding the agent put the old domain back')
  await context.close()
})

/** Holds the account server's answer to one call until it is let go. */
const holdCall = (page, part) => page.evaluate((p) => {
  const answer = new Promise((resolve) => { window.harnessLetGo = resolve })
  window.harnessHold = (path) => (path.includes(p) ? answer : Promise.resolve())
}, part)
const letGo = (page) => page.evaluate(() => window.harnessLetGo())

test('a domain typed while an agent is being removed stays', async () => {
  const { page, context, handle } = await settings()
  const domain = page.getByLabel('Domain', { exact: true })
  handle.open()
  await page.getByLabel('Agent id').fill(HANDLE)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await added(page)
  await holdCall(page, 'memberspace.removeMembers')
  await page.getByRole('button', { name: `Remove ${AGENT}`, exact: true }).click()
  await domain.fill('other.test')
  await domain.blur()
  await letGo(page)
  await page.getByRole('button', { name: `Remove ${AGENT}`, exact: true }).waitFor({ state: 'detached', timeout: 10000 })
  assert.equal(await domain.inputValue(), 'other.test', 'removing the agent put the old domain back')
  await context.close()
})

test('a domain typed while a publication is being made stays, and the publication is chosen', async () => {
  const { page, context } = await settings()
  const domain = page.getByLabel('Domain', { exact: true })
  const form = page.getByRole('form', { name: 'New publication' })
  await page.getByRole('button', { name: 'New publication', exact: true }).click()
  await form.getByLabel('Name', { exact: true }).fill('Field notes')
  await holdCall(page, 'com.atproto.repo.putRecord')
  await form.getByRole('button', { name: 'Create', exact: true }).click()
  await form.getByRole('button', { name: 'Creating…', exact: true }).waitFor({ timeout: 10000 })
  await domain.fill('other.test')
  await domain.blur()
  await letGo(page)
  await form.waitFor({ state: 'detached', timeout: 10000 })
  assert.equal(await domain.inputValue(), 'other.test', 'the new publication put the old domain back')
  assert.match(await page.getByLabel('Publication', { exact: true }).evaluate((s) => s.selectedOptions[0]?.textContent ?? ''), /Field notes/)
  await context.close()
})

test('a domain typed while Save is under way is not called saved', async () => {
  const { page, context } = await settings()
  const domain = page.getByLabel('Domain', { exact: true })
  await holdCall(page, 'space.putRecord')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('button', { name: 'Saving…', exact: true }).waitFor({ timeout: 10000 })
  await domain.fill('other.test')
  await domain.blur()
  await letGo(page)
  await page.getByRole('button', { name: 'Save', exact: true }).waitFor({ timeout: 10000 })
  assert.equal(await domain.inputValue(), 'other.test')
  assert.equal(await page.getByRole('status').filter({ hasText: /^Saved$/ }).count(), 0, 'Garden says Saved, and the domain on screen is not')
  await context.close()
})

test('a domain typed before the saved settings arrive stays', async () => {
  const { page, context } = await settings()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('status').filter({ hasText: /^Saved$/ }).waitFor({ timeout: 10000 })
  await page.addInitScript(() => {
    const answer = new Promise((resolve) => { window.harnessLetGo = resolve })
    window.harnessHold = (path) => (path.includes('space.getRecord') && path.includes('garden.mysilio.garden') ? answer : Promise.resolve())
  })
  await page.evaluate(() => window.harnessKeep())
  await page.reload()
  await ready(page)
  await toGardens(page)
  await page.locator('.garden-band').getByRole('link', { name: 'Settings', exact: true }).click()
  const domain = page.getByLabel('Domain', { exact: true })
  await domain.fill('other.test')
  await domain.blur()
  await letGo(page)
  await page.waitForTimeout(1000)
  assert.equal(await domain.inputValue(), 'other.test', 'the saved settings arrived late and replaced what was typed')
  await context.close()
})
