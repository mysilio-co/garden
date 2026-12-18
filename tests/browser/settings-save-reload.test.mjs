import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'
import { serveTangled, serveHostedTangled } from './tangled-fixtures.mjs'

const DOMAIN = 'example.test'
let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

async function toSettings(page) {
  await toGardens(page)
  await page.locator('.garden-band').getByRole('link', { name: 'Settings', exact: true }).click()
}

test('Save keeps the domain, publication and repository across a reload; an unsaved change does not', async () => {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  await serveTangled(context)
  await serveHostedTangled(context)
  const page = await context.newPage()
  await page.goto(`${server.url}/harness`)
  await ready(page)
  await toSettings(page)
  await page.getByLabel('Domain', { exact: true }).fill(DOMAIN)
  await page.getByLabel('Domain', { exact: true }).blur()
  await page.getByRole('button', { name: 'New repository', exact: true }).click()
  await page.getByRole('form', { name: 'New repository' }).getByRole('button', { name: 'Create', exact: true }).click()
  await page.getByRole('form', { name: 'New repository' }).waitFor({ state: 'detached', timeout: 10000 })
  await page.getByRole('button', { name: 'New publication', exact: true }).click()
  const f = page.getByRole('form', { name: 'New publication' })
  await f.getByLabel('Name').fill('Walks')
  await f.getByRole('button', { name: 'Create', exact: true }).click()
  await f.waitFor({ state: 'detached', timeout: 10000 })
  const chosen = async () => ({
    domain: await page.getByLabel('Domain', { exact: true }).inputValue(),
    publication: await page.getByLabel('Publication').evaluate((s) => s.selectedOptions[0]?.textContent),
    repository: await page.getByLabel('Repository').evaluate((s) => s.selectedOptions[0]?.textContent),
  })
  const before = await chosen()
  assert.equal(before.repository, DOMAIN)
  assert.match(before.publication, /Walks/)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('status').filter({ hasText: /^Saved$/ }).waitFor({ timeout: 10000 })
  await page.evaluate(() => window.harnessKeep())
  await page.reload()
  await ready(page)
  await toSettings(page)
  await page.waitForFunction(() => document.querySelector('#garden-repository')?.selectedOptions[0]?.textContent === 'example.test', null, { timeout: 10000 })
  assert.deepEqual(await chosen(), before)
  await page.getByLabel('Publication').selectOption('')
  await page.evaluate(() => window.harnessKeep())
  await page.reload()
  await ready(page)
  await toSettings(page)
  await page.waitForFunction(() => document.querySelector('#garden-repository')?.selectedOptions[0]?.textContent === 'example.test', null, { timeout: 10000 })
  assert.deepEqual(await chosen(), before)
  await context.close()
})
