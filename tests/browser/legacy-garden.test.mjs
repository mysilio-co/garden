// Characterization tests for a garden's page in the old app (the `main` branch): its notes as cards.
// Measured in the old app signed in, on a garden with three notes, and held against the new Gardens page.
// Against the old app: the variables in legacy-rig.mjs.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, toGardens } from './helpers.mjs'
import { LEGACY, openGardenPage, makeNote } from './legacy-rig.mjs'

const NOTES = ['Moss', 'Lichen', 'Fern'] // made in this order, so Fern is the newest

let server, browser, base
before(async () => {
  browser = await launch()
  if (LEGACY) base = LEGACY
  else { server = await serve(); base = server.url }
})
after(async () => { await browser?.close(); server?.close() })

// A garden's page holding the three notes, at `width`.
async function gardenWithNotes(width) {
  const { page, context } = await openGardenPage(browser, base, 1366)
  for (const name of NOTES) {
    if (await page.locator('h3', { hasText: new RegExp(`^${name}$`) }).count()) continue
    await makeNote(page, name)
    if (LEGACY) {
      await page.getByText(process.env.GARDEN_PARITY_LEGACY_GARDEN, { exact: true }).first().click()
      await page.waitForTimeout(3000)
    } else await toGardens(page)
  }
  await page.setViewportSize({ width, height: 844 })
  await page.waitForTimeout(700)
  return { page, context }
}

// Each card: its outer box (the nearest ancestor of its title with a shadow), and its parts.
const cards = (page) => page.evaluate(() => {
  const box = (e) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round) }
  const st = (e, ...p) => { const s = getComputedStyle(e); return p.map((k) => s[k]) }
  return [...document.querySelectorAll('h3')].filter((h) => h.getBoundingClientRect().width > 0).map((h) => {
    let card = h
    while (card && card !== document.body && getComputedStyle(card).boxShadow === 'none') card = card.parentElement
    const leaves = [...card.querySelectorAll('*')].filter((e) => e.children.length === 0 && e.textContent.trim())
    const byText = (re) => leaves.find((e) => re.test(e.textContent.trim()))
    const author = card.querySelector('.text-my-yellow') || null
    const avatar = card.querySelector('.rounded-full')
    const note = byText(/^Note$/), edited = byText(/^Last Edited:/)
    return {
      title: h.textContent.trim(),
      box: box(card),
      radius: st(card, 'borderTopLeftRadius')[0],
      titleStyle: st(h, 'fontSize', 'fontWeight', 'color'),
      author: author && st(author, 'fontSize', 'color').concat(author.textContent.trim() ? ['named'] : []),
      avatar: avatar && box(avatar).slice(2),
      note: note && st(note, 'fontSize', 'fontWeight', 'color'),
      edited: edited && st(edited, 'fontSize', 'color'),
    }
  })
})

async function editSoItBecomesLastEdited(page, name) {
  await page.locator('h3', { hasText: new RegExp(`^${name}$`) }).first().click()
  await page.waitForTimeout(LEGACY ? 4000 : 800)
  await page.locator('[contenteditable="true"]').last().click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' ')
  await page.waitForTimeout(LEGACY ? 4000 : 800)
  if (LEGACY) { await page.getByText(process.env.GARDEN_PARITY_LEGACY_GARDEN, { exact: true }).first().click(); await page.waitForTimeout(3500) }
  else await toGardens(page)
}

test("a garden's notes are cards, the last edited first, each 384 px tall with a rounded shadowed edge", async () => {
  const { page, context } = await gardenWithNotes(1366)
  for (const name of NOTES) await editSoItBecomesLastEdited(page, name)
  const cs = await cards(page)
  assert.deepEqual(cs.map((c) => c.title), ['Fern', 'Lichen', 'Moss'])
  for (const c of cs) {
    assert.equal(c.box[3], 384, `${c.title}'s height`)
    assert.equal(c.radius, '8px', `${c.title}'s corners`)
  }
  await context.close()
})

test('the cards run one to a row below 640 px, two from 640, three from 1024, 24 px apart', async () => {
  for (const [width, perRow] of [[390, 1], [639, 1], [640, 2], [890, 2], [1023, 2], [1024, 3], [1366, 3]]) {
    const { page, context } = await gardenWithNotes(width)
    const cs = await cards(page)
    const firstRow = cs.filter((c) => c.box[1] === cs[0].box[1])
    assert.equal(firstRow.length, perRow, `cards in the first row at ${width}`)
    if (perRow > 1) assert.equal(firstRow[1].box[0] - (firstRow[0].box[0] + firstRow[0].box[2]), 24, `the gap at ${width}`)
    await context.close()
  }
})

test("a card's words: the title 20 px bold gray-700, the author in my-yellow by a 20 px avatar, then 'Note' in my-green and 'Last Edited'", async () => {
  const { page, context } = await gardenWithNotes(1366)
  const [c] = await cards(page)
  assert.deepEqual(c.titleStyle, ['20px', '700', 'rgb(55, 65, 81)'])
  assert.deepEqual(c.author, ['14px', 'rgb(242, 184, 34)', 'named'], 'the author line')
  assert.deepEqual(c.avatar, [20, 20], 'the avatar')
  assert.deepEqual(c.note, ['14px', '600', 'rgb(14, 144, 163)'], "'Note'")
  assert.deepEqual(c.edited, ['14px', 'rgb(209, 213, 219)'], "'Last Edited'")
  await context.close()
})

test('a card opens its note', async () => {
  const { page, context } = await gardenWithNotes(1366)
  await page.locator('h3', { hasText: /^Lichen$/ }).click()
  await page.waitForTimeout(LEGACY ? 4000 : 600)
  assert.equal(await page.locator('.text-4xl', { hasText: /^Lichen$/ }).count(), 1, "Lichen's page didn't open")
  await context.close()
})
