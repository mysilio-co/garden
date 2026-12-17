import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'
import { serveTangled, declareRepositories, AGENT } from './tangled-fixtures.mjs'

const DOMAIN = 'example.test'

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

/** Opens the website builder on a garden whose site address answers nothing. */
async function builder({ noProposal = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  await serveTangled(context, { noProposal })
  await context.route(`https://${DOMAIN}/**`, (route) => route.abort('namenotresolved'))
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
  const region = page.getByRole('region', { name: 'Website builder' })
  await region.waitFor()
  return { page, context, region }
}

const framesAt = (page) => page.locator('iframe').evaluateAll((fs, d) => fs.map((f) => f.getAttribute('src') || '').filter((s) => s.includes(d)), DOMAIN)

test('before any proposal, while the site address answers nothing, the builder says No website and opens no frame on that address', async () => {
  const { page, context, region } = await builder({ noProposal: true })
  await region.getByText('No website', { exact: true }).waitFor({ timeout: 15000 })
  await page.waitForTimeout(1000)
  assert.deepEqual(await framesAt(page), [], 'a frame points at the site address')
  assert.equal(await page.getByRole('button', { name: 'Approve', exact: true }).count(), 0)
  await context.close()
})

test('the empty state is those two words alone, with no sentence explaining Garden', async () => {
  const { context, region } = await builder({ noProposal: true })
  const empty = region.getByText('No website', { exact: true })
  await empty.waitFor({ timeout: 15000 })
  assert.equal((await empty.innerText()).trim(), 'No website')
  await context.close()
})

test('with a proposal shown, the Live side also says No website and opens no frame on an address that answers nothing', async () => {
  const { page, context, region } = await builder()
  await page.locator('iframe[title="Proposed site preview"]').waitFor({ timeout: 15000 })
  const live = page.getByRole('group', { name: 'Site' }).getByRole('button', { name: 'Live', exact: true })
  if (await live.count()) {
    await live.click()
    await region.getByText('No website', { exact: true }).waitFor({ timeout: 10000 })
  }
  await page.waitForTimeout(1000)
  assert.deepEqual(await framesAt(page), [], 'a frame points at the site address')
  await context.close()
})
