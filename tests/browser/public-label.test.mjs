import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'
import { serveTangled, serveTangledApi, declareRepositories, AGENT } from './tangled-fixtures.mjs'

const LABEL = 'Public on Tangled'
let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

async function settings(width) {
  const context = await browser.newContext({ viewport: { width, height: 768 } })
  await serveTangled(context)
  await serveTangledApi(context)
  await context.route('https://example.test/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><h1>Live site</h1>' }))
  const page = await context.newPage()
  await page.goto(`${server.url}/harness?merge`)
  await ready(page)
  await declareRepositories(page)
  await toGardens(page)
  await page.locator('.garden-band').getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Domain', { exact: true }).fill('example.test')
  return { page, context }
}

for (const width of [1360, 390]) test(`who can read a repository shows before it is made, where it is chosen and beside a proposal, at ${width} px`, async () => {
  const { page, context } = await settings(width)
  const label = (within) => within.getByText(LABEL, { exact: true })
  const inView = async (found) => { const box = await found.boundingBox(); assert.ok(box && box.x >= 0 && box.x + box.width <= width, 'the label is cut off') }
  assert.equal(await label(page).count(), 0, 'a label shows with no repository chosen')

  await page.getByRole('button', { name: 'New repository', exact: true }).click()
  const form = page.getByRole('form', { name: 'New repository' })
  await label(form).waitFor({ timeout: 5000 })
  await inView(label(form))
  await form.getByRole('button', { name: 'Cancel', exact: true }).click()

  const choice = page.getByLabel('Repository')
  await choice.selectOption({ label: 'site' })
  await label(page).waitFor({ timeout: 5000 })
  await inView(label(page))
  assert.equal(await choice.evaluate((s) => document.getElementById(s.getAttribute('aria-describedby'))?.textContent), LABEL)

  await page.getByLabel('Agent id').fill(AGENT)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.locator('.garden-band').getByRole('button', { name: 'Website', exact: true }).click()
  await page.locator('iframe[title="Proposed site preview"]').waitFor({ timeout: 15000 })
  await label(page).waitFor({ timeout: 5000 })
  await inView(label(page))
  await context.close()
})

test('the label goes when no repository is chosen, and when the live site is showing', async () => {
  const { page, context } = await settings(1360)
  const label = (within) => within.getByText(LABEL, { exact: true })
  const choice = page.getByLabel('Repository', { exact: true })
  await choice.selectOption({ label: 'site' })
  await label(page).waitFor({ timeout: 5000 })
  await choice.selectOption('')
  await label(page).waitFor({ state: 'detached', timeout: 5000 })
  assert.equal(await choice.getAttribute('aria-describedby'), null)

  await choice.selectOption({ label: 'site' })
  await page.getByLabel('Agent id').fill(AGENT)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.locator('.garden-band').getByRole('button', { name: 'Website', exact: true }).click()
  await page.locator('iframe[title="Proposed site preview"]').waitFor({ timeout: 15000 })
  const preview = page.locator('.builder-preview')
  await label(preview).waitFor({ timeout: 5000 })
  await preview.getByRole('button', { name: 'Live', exact: true }).click()
  await label(preview).waitFor({ state: 'detached', timeout: 5000 })
  await context.close()
})
