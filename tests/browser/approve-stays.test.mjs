import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'
import { serveTangled, declareRepositories, AGENT } from './tangled-fixtures.mjs'

const DOMAIN = 'example.test'

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

/** Opens the website builder on a garden whose site address answers nothing. */
async function builder() {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  await serveTangled(context, {})
  const siteRequests = []
  await context.route(`https://${DOMAIN}/**`, (route) => { siteRequests.push(route.request().url()); return route.abort('namenotresolved') })
  const page = await context.newPage()
  await page.goto(`${server.url}/harness`)
  await ready(page)
  await declareRepositories(page)
  await toGardens(page)
  await page.locator('.garden-band').getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Domain', { exact: true }).fill(DOMAIN)
  await page.getByLabel('Domain', { exact: true }).blur()
  await page.getByLabel('Repository').selectOption({ label: 'site' })
  await page.getByLabel('Agent id').fill(AGENT)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.locator('.garden-band').getByRole('button', { name: 'Website', exact: true }).click()
  await page.getByRole('region', { name: 'Website builder' }).waitFor()
  return { page, context, siteRequests }
}

const proposed = (page) => page.locator('iframe[title="Proposed site preview"]')

test('after Approve the frame stays on the version just approved, says Approved, and never turns to the site address', async () => {
  const { page, context, siteRequests } = await builder()
  await proposed(page).waitFor({ timeout: 15000 })
  await page.frameLocator('iframe[title="Proposed site preview"]').getByRole('heading', { name: 'Walk on the ridge' }).waitFor()
  const before = siteRequests.length
  await page.getByRole('button', { name: 'Approve', exact: true }).click()
  await page.getByRole('status').filter({ hasText: /^Approved$/ }).waitFor({ timeout: 10000 })
  await page.waitForTimeout(1000)
  assert.equal(await proposed(page).count(), 1, 'the approved version is no longer in the frame')
  await page.frameLocator('iframe[title="Proposed site preview"]').getByRole('heading', { name: 'Walk on the ridge' }).waitFor({ timeout: 2000 })
  const srcs = await page.locator('iframe').evaluateAll((fs) => fs.map((f) => f.getAttribute('src')).filter(Boolean))
  assert.deepEqual(srcs.filter((s) => s.includes(DOMAIN)), [], `a frame points at the site address: ${srcs.join(', ')}`)
  assert.deepEqual(siteRequests.slice(before), [], 'Garden asked the site address for a page after Approve')
  assert.equal(await page.getByRole('button', { name: 'Approve', exact: true }).count(), 0, 'Approve is still offered after the approval')
  assert.equal((await page.getByRole('status').filter({ hasText: /Approved/ }).innerText()).trim(), 'Approved')
  await context.close()
})
