import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, toGardens } from './helpers.mjs'
import { LEGACY, openGardenPage, makeNote } from './legacy-rig.mjs'

const GARDEN_ENTRIES_IN_THE_NAV = LEGACY ? ['Nursery', 'Public', 'Private', 'Compost'] : ['Your garden', 'Compost']
const GRAY_200 = 'rgb(229, 231, 235)'
const SIDEBAR_WIDTH = 256

let server, browser, base
before(async () => {
  browser = await launch()
  if (LEGACY) base = LEGACY
  else { server = await serve(); base = server.url }
})
after(async () => { await browser?.close(); server?.close() })

/** A garden's page at 1366 px with a note named Moss in the garden. */
async function gardenPageWithMoss() {
  const { page, context } = await openGardenPage(browser, base, 1366)
  if (!LEGACY) { await makeNote(page, 'Moss'); await toGardens(page) }
  return { page, context }
}

/** Every visible line of text in the sidebar column, with its box and look, top to bottom. */
const sidebarLines = (page) => page.evaluate((sidebarWidth) => {
  const leaves = [...document.querySelectorAll('body *')].filter((e) => {
    const r = e.getBoundingClientRect()
    return r.width > 0 && r.height > 0 && r.x < sidebarWidth && e.textContent.trim() && [...e.children].every((c) => !c.textContent.trim())
  })
  return leaves.map((e) => {
    const s = getComputedStyle(e), r = e.getBoundingClientRect()
    const clickable = e.closest('button, a')
    const clickableBox = (clickable ?? e).getBoundingClientRect()
    return { text: e.textContent.trim(), box: [r.x, r.y, r.width, r.height].map(Math.round), right: Math.round(clickableBox.right), size: s.fontSize, weight: s.fontWeight, color: getComputedStyle(clickable ?? e).color, bg: getComputedStyle(clickable ?? e).backgroundColor, clickable: !!clickable }
  }).sort((a, b) => a.box[1] - b.box[1])
}, SIDEBAR_WIDTH)

const gardenEntries = (lines) => lines.filter((l) => l.clickable && l.size === '14px' && l.box[1] < 600 && !['New Garden', 'Today'].includes(l.text))

test('the nav lists each garden by name, Compost among them, each its own entry in 14 px medium, 24 px apart, 16 px in from the line above', async () => {
  const { page, context } = await gardenPageWithMoss()
  const lines = await sidebarLines(page)
  const entries = gardenEntries(lines)
  assert.deepEqual(entries.map((e) => e.text), GARDEN_ENTRIES_IN_THE_NAV)
  for (const e of entries) assert.deepEqual([e.size, e.weight], ['14px', '500'], e.text)
  for (const e of entries) assert.ok(e.right <= SIDEBAR_WIDTH, `${e.text}'s entry runs to ${e.right}, past the sidebar's ${SIDEBAR_WIDTH}`)
  for (let i = 1; i < entries.length; i++) assert.equal(entries[i].box[1] - entries[i - 1].box[1], 24, `the gap above ${entries[i].text}`)
  const above = lines.filter((l) => l.box[1] < entries[0].box[1]).pop()
  assert.equal(entries[0].box[0] - above.box[0], 16, `${entries[0].text} sits ${entries[0].box[0] - above.box[0]} px in from "${above.text}"`)
  await context.close()
})

const THE_REBUILD_MARKS_THE_CURRENT_GARDEN = !LEGACY && "the rebuild marks the current garden; the old app's lack of a mark is a gap it closes"
const THE_OLD_APP_MARKS_NO_GARDEN = LEGACY && 'the old app marks no garden as current, a gap the rebuild closes'
const GRAY_400 = 'rgb(156, 163, 175)'

test("no garden's entry is marked as the current one, with the pointer away from the nav", { skip: THE_REBUILD_MARKS_THE_CURRENT_GARDEN }, async () => {
  const { page, context } = await gardenPageWithMoss()
  await page.mouse.move(700, 500)
  await page.waitForTimeout(400)
  for (const e of gardenEntries(await sidebarLines(page))) assert.deepEqual([e.bg, e.color], ['rgba(0, 0, 0, 0)', GRAY_200], e.text)
  await context.close()
})

test("the current garden's entry is marked, on gray-400 and with aria-current", { skip: THE_OLD_APP_MARKS_NO_GARDEN }, async () => {
  const { page, context } = await gardenPageWithMoss()
  await page.mouse.move(700, 500)
  await page.waitForTimeout(400)
  const [current, ...others] = gardenEntries(await sidebarLines(page))
  assert.equal(current.bg, GRAY_400, `${current.text}'s background`)
  for (const e of others) assert.equal(e.bg, 'rgba(0, 0, 0, 0)', `${e.text}'s background`)
  const marked = await page.getByRole('button', { name: current.text, exact: true }).first().getAttribute('aria-current')
  assert.equal(marked, 'page', `${current.text} carries no aria-current`)
  await context.close()
})

test("no note's title shows in the nav, on the garden's page or on the note's own page", async () => {
  const { page, context } = await gardenPageWithMoss()
  assert.ok(!(await sidebarLines(page)).some((l) => l.text === 'Moss'), 'Moss is in the nav on the garden page')
  await page.locator('h3', { hasText: /^Moss$/ }).first().click()
  await page.waitForTimeout(LEGACY ? 4500 : 1000)
  assert.ok(!(await sidebarLines(page)).some((l) => l.text === 'Moss'), "Moss is in the nav on Moss's page")
  await context.close()
})

test("clicking a garden's entry opens that garden's page, and Compost's opens the compost", async () => {
  const { page, context } = await gardenPageWithMoss()
  await page.locator('h3', { hasText: /^Moss$/ }).first().click()
  await page.waitForTimeout(LEGACY ? 4500 : 1000)
  const entries = gardenEntries(await sidebarLines(page))
  const first = entries[0]
  await page.mouse.click(first.box[0] + first.box[2] / 2, first.box[1] + first.box[3] / 2)
  await page.waitForTimeout(LEGACY ? 4000 : 800)
  assert.equal(await page.locator('h3', { hasText: /^Moss$/ }).count(), 1, `${first.text}'s page doesn't show Moss's card`)
  const compost = gardenEntries(await sidebarLines(page)).find((e) => e.text === 'Compost')
  await page.mouse.click(compost.box[0] + compost.box[2] / 2, compost.box[1] + compost.box[3] / 2)
  await page.waitForTimeout(LEGACY ? 4000 : 800)
  assert.match(await page.locator('.text-4xl, h1').first().innerText(), /Compost/)
  await context.close()
})

const NEW_GARDEN_IS_ONLY_IN_THIS_APP = LEGACY && 'the old app has no New Garden button; asked for on 2026-12-11'
const NEW_GARDEN_IS_ITS_OWN_PIECE = !LEGACY && 'New Garden is the next piece, after what making a garden needs on the server is settled'
const COMPOST_BANNER_IS_ONLY_IN_THIS_APP = LEGACY && 'the old app has no compost banner; kept on 2026-12-11'

async function compostTheOpenNote(page) {
  await page.getByRole('button', { name: 'Move to compost' }).click()
  await page.waitForTimeout(800)
}

async function openCompostEntry(page) {
  const compost = gardenEntries(await sidebarLines(page)).find((e) => e.text === 'Compost')
  await page.mouse.click(compost.box[0] + compost.box[2] / 2, compost.box[1] + compost.box[3] / 2)
  await page.waitForTimeout(LEGACY ? 4000 : 800)
}

const cardHeights = (page) => page.evaluate(() => [...document.querySelectorAll('h3')].filter((h) => h.getBoundingClientRect().width > 0).map((h) => {
  let card = h
  while (card && card !== document.body && getComputedStyle(card).boxShadow === 'none') card = card.parentElement
  return { title: h.textContent.trim(), height: Math.round(card.getBoundingClientRect().height) }
}))

test("Compost's page shows its notes as 384 px cards, as a garden's page does", async () => {
  const { page, context } = await gardenPageWithMoss()
  if (!LEGACY) {
    await page.locator('h3', { hasText: /^Moss$/ }).first().click()
    await page.waitForTimeout(800)
    await compostTheOpenNote(page)
  }
  await openCompostEntry(page)
  const cards = await cardHeights(page)
  assert.ok(cards.length >= 1, "Compost's page shows no cards")
  if (!LEGACY) assert.ok(cards.some((c) => c.title === 'Moss'), "Moss isn't among Compost's cards")
  for (const c of cards) assert.equal(c.height, 384, `${c.title}'s card`)
  await context.close()
})

test("a composted note's page says it is in the compost, in the shared note-banner style, and its Restore brings the note back to its garden", { skip: COMPOST_BANNER_IS_ONLY_IN_THIS_APP }, async () => {
  const { page, context } = await gardenPageWithMoss()
  await page.locator('h3', { hasText: /^Moss$/ }).first().click()
  await page.waitForTimeout(800)
  await compostTheOpenNote(page)
  await openCompostEntry(page)
  await page.locator('h3', { hasText: /^Moss$/ }).first().click()
  await page.waitForTimeout(800)
  const banner = page.locator('.note-banner', { hasText: 'in the compost' })
  assert.equal(await banner.count(), 1, 'no compost banner')
  await banner.getByRole('button', { name: /Restore/ }).click()
  await page.waitForTimeout(800)
  const first = gardenEntries(await sidebarLines(page))[0]
  await page.mouse.click(first.box[0] + first.box[2] / 2, first.box[1] + first.box[3] / 2)
  await page.waitForTimeout(800)
  assert.equal(await page.locator('h3', { hasText: /^Moss$/ }).count(), 1, `Moss isn't back in ${first.text}`)
  await context.close()
})

test('a New Garden button sits first in the gardens list, in the entries\' style', { skip: NEW_GARDEN_IS_ONLY_IN_THIS_APP, todo: NEW_GARDEN_IS_ITS_OWN_PIECE }, async () => {
  const { page, context } = await gardenPageWithMoss()
  const lines = await sidebarLines(page)
  const button = lines.find((l) => l.text === 'New Garden')
  assert.ok(button && button.clickable, 'no New Garden button in the nav')
  const entries = gardenEntries(lines)
  assert.ok(button.box[1] < entries[0].box[1], 'New Garden is not above the gardens')
  assert.equal(entries[0].box[1] - button.box[1], 24, 'New Garden sits one entry above the first garden')
  assert.deepEqual([button.size, button.weight, button.box[0]], ['14px', '500', entries[0].box[0]])
  await context.close()
})

test('New Garden asks for a name; Create stays off with no name or a name in use; Create lists the garden by name and opens its page with no cards', { skip: NEW_GARDEN_IS_ONLY_IN_THIS_APP, todo: NEW_GARDEN_IS_ITS_OWN_PIECE }, async () => {
  const { page, context } = await gardenPageWithMoss()
  await page.getByRole('button', { name: 'New Garden' }).click()
  await page.waitForTimeout(500)
  const dialog = page.getByRole('dialog')
  const create = dialog.getByRole('button', { name: 'Create' })
  assert.equal(await create.isDisabled(), true, 'Create is on with no name')
  await dialog.getByRole('textbox').first().fill('Your garden')
  assert.equal(await create.isDisabled(), true, 'Create is on for a name already in use')
  await dialog.getByRole('textbox').first().fill('Fernery')
  assert.equal(await create.isDisabled(), false, 'Create is off with a new name')
  await create.click()
  await page.waitForTimeout(1000)
  assert.ok(gardenEntries(await sidebarLines(page)).some((e) => e.text === 'Fernery'), 'Fernery is not in the nav')
  assert.match(await page.locator('.text-4xl, h1').first().innerText(), /Fernery/)
  assert.equal((await cardHeights(page)).length, 0, "Fernery's page shows cards")
  await context.close()
})
