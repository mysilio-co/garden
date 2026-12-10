// The Gardens home shows the garden's notes as the legacy app's cards (legacy/components/Cards.jsx and
// cards/Card.jsx): a grid of one, two and three columns, each card with legacy's cover, title and footer.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch } from './helpers.mjs'

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })
async function open(viewport = { width: 1360, height: 768 }) {
  const context = await browser.newContext({ viewport })
  const page = await context.newPage()
  await page.goto(`${server.url}/harness`)
  await page.getByRole('button', { name: 'New note' }).waitFor()
  return { page, context }
}
async function note(page, title, text) {
  await page.getByRole('button', { name: 'New note' }).click()
  await page.locator('#title').waitFor()
  await page.keyboard.type(title)
  await page.keyboard.press('Enter')
  await page.keyboard.type(text)
  await page.waitForTimeout(250)
}
const home = async (page) => {
  const gardens = page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Gardens', exact: true })
  if (await gardens.isVisible()) await gardens.click()
  else { await page.getByRole('button', { name: 'Open sidebar' }).click(); await page.waitForTimeout(400); await page.getByRole('dialog').getByRole('button', { name: 'Gardens', exact: true }).click(); await page.waitForTimeout(400) }
  await page.locator('.garden-cards').waitFor({ timeout: 5000 })
}
const style = (loc, prop) => loc.evaluate((el, p) => getComputedStyle(el)[p], prop)

test("an empty garden says legacy's line", async () => {
  const { page, context } = await open()
  await page.getByText('You have nothing in your garden yet. Add something using the New button in the header above.').waitFor({ timeout: 5000 })
  await context.close()
})

test('the Gardens home lists the notes as cards, newest tended first, each opening its note', async () => {
  const { page, context } = await open()
  await note(page, 'Ash', 'First.')
  await note(page, 'Birch', 'Second.')
  await note(page, 'Cedar', 'Third.')
  await home(page)
  const titles = await page.locator('.garden-cards .garden-card h3').allInnerTexts()
  assert.deepEqual(titles.slice(0, 3), ['Cedar', 'Birch', 'Ash'])
  await page.locator('.garden-card', { hasText: 'Birch' }).click()
  await page.waitForTimeout(300)
  assert.equal(await page.locator('#title').inputValue(), 'Birch')
  await context.close()
})

test("a card is legacy's Card: 160 px cover with the green gradient and splash, gray-700 bold title, 'Note' and 'Last Edited'", async () => {
  const { page, context } = await open()
  await note(page, 'Moss', 'On the oak.')
  await home(page)
  const card = page.locator('.garden-card').first()
  const cover = card.locator('.h-40').first()
  assert.ok(Math.abs((await cover.boundingBox()).height - 160) <= 1, 'cover is not 160 px')
  assert.match(await style(cover, 'borderBottomWidth'), /^4px$/)
  assert.match(await style(card.locator('.bg-gradient-to-b').first(), 'backgroundImage'), /gradient/)
  assert.match(await card.locator('img').first().getAttribute('src'), /note-card-splash/)
  const h3 = card.locator('h3')
  assert.equal(await style(h3, 'color'), 'rgb(55, 65, 81)')
  assert.equal(await style(h3, 'fontWeight'), '700')
  assert.equal(await style(h3, 'fontSize'), '20px')
  const footer = await card.locator('footer').innerText()
  assert.match(footer, /^Note\s*Last Edited: (now|\d+ seconds? ago|\d+ minutes? ago)$/)
  assert.equal(await style(card.locator('footer span').first(), 'color'), 'rgb(14, 144, 163)')
  await context.close()
})

test('the grid is one column on a phone, two from sm, three from lg, with nothing off the screen', async () => {
  for (const [width, height, cols] of [[390, 844, 1], [640, 800, 2], [890, 626, 2], [1360, 768, 3]]) {
    const { page, context } = await open({ width, height })
    for (const t of ['Ash', 'Birch', 'Cedar']) await note(page, t, 'Words.')
    await home(page)
    const tops = await page.locator('.garden-card').evaluateAll((els) => els.slice(0, 3).map((e) => Math.round(e.getBoundingClientRect().top)))
    const perRow = tops.filter((t) => t === tops[0]).length
    assert.equal(perRow, cols, `at ${width}: ${perRow} cards in the first row`)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    await context.close()
  }
})
