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
