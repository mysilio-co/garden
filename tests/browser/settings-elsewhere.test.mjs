import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'
import { serveTangled, serveHostedTangled } from './tangled-fixtures.mjs'

const SAID = 'Not saved: changed elsewhere'
let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

const domain = (page) => page.getByLabel('Domain', { exact: true })
const press = (page) => page.getByRole('button', { name: 'Save', exact: true }).click()
const says = (page, text) => page.getByRole('status').filter({ hasText: text }).waitFor({ timeout: 10000 })
async function type(page, value) { await domain(page).fill(value); await domain(page).blur() }
async function toSettings(page) {
  await ready(page)
  await toGardens(page)
  await page.locator('.garden-band').getByRole('link', { name: 'Settings', exact: true }).click()
}
/** The stored garden record's value; with `fields`, sets them first, as another device would. */
const stored = (page, fields) => page.evaluate((set) => {
  const record = [...window.harnessSpaces.values()].map((s) => s.get('self')).find((r) => r?.collection === 'garden.mysilio.garden')
  if (set) record.value = { ...record.value, ...set }
  return record.value
}, fields)

async function opened(width = 1360) {
  const context = await browser.newContext({ viewport: { width, height: 768 } })
  await serveTangled(context)
  await serveHostedTangled(context)
  const page = await context.newPage()
  await page.goto(`${server.url}/harness`)
  await toSettings(page)
  await type(page, 'first.test')
  await page.getByRole('button', { name: 'New publication', exact: true }).click()
  const form = page.getByRole('form', { name: 'New publication' })
  await form.getByLabel('Name', { exact: true }).fill('Field notes')
  await form.getByRole('button', { name: 'Create', exact: true }).click()
  await form.waitFor({ state: 'detached', timeout: 10000 })
  await press(page)
  await says(page, /^Saved$/)
  return { page, context }
}

for (const width of [1360, 390]) test(`settings changed on another device are shown, not overwritten, and a second Save saves, at ${width} px`, async () => {
  const { page, context } = await opened(width)
  const { publication } = await stored(page)
  assert.ok(publication)
  await stored(page, { domain: 'elsewhere.test' })
  await page.getByLabel('Publication', { exact: true }).selectOption('')
  await press(page)
  await says(page, SAID)
  assert.equal((await stored(page)).domain, 'elsewhere.test', 'the other device\'s domain was overwritten')
  assert.equal((await stored(page)).publication, publication, 'something was written')
  assert.equal(await domain(page).inputValue(), 'elsewhere.test')
  assert.equal(await page.getByLabel('Publication', { exact: true }).inputValue(), '', 'the choice made here was lost')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/elsewhere-${width}.png` })
  await press(page)
  await says(page, /^Saved$/)
  const now = await stored(page)
  assert.equal(now.domain, 'elsewhere.test')
  assert.equal('publication' in now, false)
  await context.close()
})

test('when both devices changed the same field, the one typed here stays on screen and is saved only by a second Save', async () => {
  const { page, context } = await opened()
  await stored(page, { domain: 'elsewhere.test' })
  await type(page, 'mine.test')
  await press(page)
  await says(page, SAID)
  assert.equal(await domain(page).inputValue(), 'mine.test')
  assert.equal((await stored(page)).domain, 'elsewhere.test')
  await press(page)
  await says(page, /^Saved$/)
  assert.equal((await stored(page)).domain, 'mine.test')
  await context.close()
})

test('settings that never loaded are not blanked by Save', async () => {
  const { page, context } = await opened()
  const before = await stored(page)
  await page.addInitScript(() => {
    let refused = false
    window.harnessHold = (path) => {
      if (refused || !path.includes('space.getRecord') || !path.includes('garden.mysilio.garden')) return Promise.resolve()
      refused = true
      return Promise.reject(new TypeError('offline'))
    }
  })
  await page.evaluate(() => window.harnessKeep())
  await page.reload()
  await toSettings(page)
  assert.equal(await domain(page).inputValue(), '', 'the settings loaded, so this shows nothing')
  await press(page)
  await says(page, SAID)
  assert.deepEqual(await stored(page), before)
  assert.equal(await domain(page).inputValue(), 'first.test')
  await context.close()
})
