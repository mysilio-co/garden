// Characterization tests for the foot of the left nav in the old app (the `main` branch): the account and
// its "..." menu. Measured in the old app signed in, and held against this app. Against the old app: the
// variables in legacy-rig.mjs.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch } from './helpers.mjs'
import { LEGACY, openGardenPage } from './legacy-rig.mjs'

let server, browser, base
before(async () => {
  browser = await launch()
  if (LEGACY) base = LEGACY
  else { server = await serve(); base = server.url }
})
after(async () => { await browser?.close(); server?.close() })

const dots = (page) => page.locator('button').filter({ hasText: /^\s*\.\.\.\s*$/ }).filter({ visible: true }).first()
const menu = (page) => page.evaluate(() => {
  const box = (e) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round) }
  const items = [...document.querySelectorAll('.menu-item, [role=menuitem]')].filter((e) => e.getBoundingClientRect().width > 0)
  return items.map((e) => ({ text: e.textContent.trim(), href: e.getAttribute('href'), box: box(e), size: getComputedStyle(e).fontSize, color: getComputedStyle(e).color }))
})

test('the "..." menu opens to the right of its button, 144 px wide, items 32 px tall in 14 px gray-700, ending in log out', async () => {
  const { page, context } = await openGardenPage(browser, base, 1366)
  const b = await dots(page).boundingBox()
  await dots(page).click()
  await page.waitForTimeout(800)
  const items = await menu(page)
  assert.ok(items.length, 'the menu did not open')
  for (const it of items) {
    assert.equal(it.box[0], Math.round(b.x), `'${it.text}' starts at ${it.box[0]}, not at the button's left edge ${Math.round(b.x)}`)
    assert.deepEqual([it.box[2], it.box[3], it.size, it.color], [144, 32, '14px', 'rgb(55, 65, 81)'], `'${it.text}'`)
  }
  assert.equal(items[items.length - 1].text, 'log out')
  await context.close()
})

test('the "..." menu lists privacy and terms of service before log out', { todo: 'this app has no privacy or terms pages yet; waits on a decision' }, async () => {
  const { page, context } = await openGardenPage(browser, base, 1366)
  await dots(page).click()
  await page.waitForTimeout(800)
  assert.deepEqual((await menu(page)).map((i) => [i.text, i.href]), [['privacy', '/privacy'], ['terms of service', '/tos'], ['log out', null]])
  await context.close()
})

test('the foot shows the name in 14 px gray-300 and, under it, "Edit profile settings" in 12 px gray-400', { todo: 'this app has no profile settings yet; waits on a decision' }, async () => {
  const { page, context } = await openGardenPage(browser, base, 1366)
  const edit = page.getByText('Edit profile settings', { exact: true }).filter({ visible: true })
  assert.equal(await edit.count(), 1, 'no "Edit profile settings"')
  assert.deepEqual(await edit.evaluate((e) => [getComputedStyle(e).fontSize, getComputedStyle(e).color]), ['12px', 'rgb(156, 163, 175)'])
  await context.close()
})
