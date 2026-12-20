import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'
import { HOSTED_KNOT, declareRepositories, serveTangled, serveHostedTangled } from './tangled-fixtures.mjs'

const NAME = 'example.test'
let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

const domainOf = (page) => page.getByLabel('Domain', { exact: true })
const chosen = (page, label) => page.getByLabel(label, { exact: true }).evaluate((s) => s.selectedOptions[0]?.textContent ?? '')
const saved = (page) => page.getByRole('status').filter({ hasText: /^Saved$/ })
const hold = (page, part) => page.evaluate((p) => {
  const answer = new Promise((resolve) => { window.harnessLetGo = resolve })
  window.harnessHold = (path) => (path.includes(p) ? answer : Promise.resolve())
}, part)
const letGo = (page) => page.evaluate(() => window.harnessLetGo())
async function openSettings(page) {
  await ready(page)
  await toGardens(page)
  await page.locator('.garden-band').getByRole('link', { name: 'Settings', exact: true }).click()
}
async function settings() {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  await serveTangled(context)
  await serveHostedTangled(context)
  let open
  const opened = new Promise((resolve) => { open = resolve })
  await context.route(`${HOSTED_KNOT}/xrpc/org.tangled.repo.createRepo`, async (route) => { await opened; await route.fallback() })
  const page = await context.newPage()
  await page.goto(`${server.url}/harness`)
  await ready(page)
  await declareRepositories(page)
  await openSettings(page)
  await domainOf(page).fill(NAME)
  await domainOf(page).blur()
  return { page, context, letRepository: open }
}

test('saved settings that arrive late fill the fields nobody typed in', async () => {
  const { page, context } = await settings()
  await page.getByLabel('Repository', { exact: true }).selectOption({ label: 'site' })
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await saved(page).waitFor({ timeout: 10000 })
  await page.addInitScript(() => {
    const answer = new Promise((resolve) => { window.harnessLetGo = resolve })
    window.harnessHold = (path) => (path.includes('space.getRecord') && path.includes('garden.mysilio.garden') ? answer : Promise.resolve())
  })
  await page.evaluate(() => window.harnessKeep())
  await page.reload()
  await openSettings(page)
  await domainOf(page).fill('other.test')
  await domainOf(page).blur()
  await letGo(page)
  await page.waitForFunction(() => document.querySelector('#garden-repository')?.selectedOptions[0]?.textContent === 'site', null, { timeout: 10000 })
  assert.equal(await domainOf(page).inputValue(), 'other.test')
  await context.close()
})

test('what is typed during Save is stored by the next Save', async () => {
  const { page, context } = await settings()
  await hold(page, 'space.putRecord')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('button', { name: 'Saving…', exact: true }).waitFor({ timeout: 10000 })
  await domainOf(page).fill('other.test')
  await domainOf(page).blur()
  await letGo(page)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await saved(page).waitFor({ timeout: 10000 })
  const stored = await page.evaluate(() => window.harnessCalls.filter((c) => c.path.includes('space.putRecord') && c.body?.collection === 'garden.mysilio.garden').map((c) => c.body.record.domain))
  assert.deepEqual(stored, [NAME, 'other.test'])
  await context.close()
})

test('a repository and a publication made at the same time are both chosen', async () => {
  const { page, context, letRepository } = await settings()
  const repository = page.getByRole('form', { name: 'New repository' }), publication = page.getByRole('form', { name: 'New publication' })
  await page.getByRole('button', { name: 'New repository', exact: true }).click()
  await page.getByRole('button', { name: 'New publication', exact: true }).click()
  await publication.getByLabel('Name', { exact: true }).fill('Field notes')
  await hold(page, 'com.atproto.repo.putRecord')
  await publication.getByRole('button', { name: 'Create', exact: true }).click()
  await repository.getByRole('button', { name: 'Create', exact: true }).click()
  await repository.getByRole('button', { name: 'Creating…', exact: true }).waitFor({ timeout: 10000 })
  letRepository()
  await repository.waitFor({ state: 'detached', timeout: 10000 })
  await letGo(page)
  await publication.waitFor({ state: 'detached', timeout: 10000 })
  await page.waitForFunction((name) => document.querySelector('#garden-repository')?.selectedOptions[0]?.textContent === name, NAME, { timeout: 10000 })
  assert.match(await chosen(page, 'Publication'), /Field notes/)
  assert.equal(await domainOf(page).inputValue(), NAME)
  await context.close()
})

for (const width of [1360, 390]) test(`an error in Settings can be read and stays on the page, at ${width} px`, async () => {
  const { page, context } = await settings()
  await page.setViewportSize({ width, height: 768 })
  await page.getByRole('button', { name: 'New repository', exact: true }).click()
  await page.getByRole('form', { name: 'New repository' }).getByLabel('Name', { exact: true }).fill('not a name')
  const error = page.locator('.ipt-error-message').first()
  await error.waitFor({ timeout: 5000 })
  const look = await error.evaluate((e) => ({ color: getComputedStyle(e).color, left: e.getBoundingClientRect().left, right: e.getBoundingClientRect().right }))
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/settings-error-${width}.png` })
  assert.equal(look.color, 'rgb(185, 28, 28)')
  assert.ok(look.left >= 0 && look.right <= width, `the error runs from ${look.left} to ${look.right}`)
  await context.close()
})
