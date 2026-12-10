// A note's connections in the legacy app's ConnectionsPanel (legacy/components/ConnectionsPanel.jsx,
// ConnectionsTabs.jsx, Label.jsx), opened from legacy's action column on the note page (NotePage.jsx).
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
const style = (loc, prop) => loc.evaluate((el, p) => getComputedStyle(el)[p], prop)
const body = (page) => page.locator('.ProseMirror')
const panel = (page) => page.getByRole('complementary', { name: 'Connections' })

// Lichen links to Moss; Fern links to Lichen. Lichen is left open.
async function threeNotes(page) {
  for (const [title, link] of [['Moss', null], ['Lichen', 'Moss'], ['Fern', 'Lichen']]) {
    await page.getByRole('button', { name: 'New note' }).click()
    await page.locator('#title').waitFor()
    await page.keyboard.type(title)
    await page.keyboard.press('Enter')
    if (link) { await page.keyboard.type(`See [[${link}`); await page.locator('.link-picker').waitFor(); await page.keyboard.press('Enter') }
    else await page.keyboard.type('Green.')
    await page.locator('#tags').fill('field, green')
    await page.waitForTimeout(300)
  }
  await page.goto(page.url().split('#')[0])
  await page.getByRole('button', { name: 'New note' }).waitFor()
}
async function openNote(page, title) {
  const nav = page.getByRole('navigation', { name: 'Notes' })
  if (await nav.first().isVisible()) await nav.first().getByRole('button', { name: new RegExp(`^${title}`) }).click()
  else { await page.getByRole('button', { name: 'Open sidebar' }).click(); await page.waitForTimeout(400); await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^${title}`) }).click(); await page.waitForTimeout(400) }
  await page.locator('#title').waitFor()
}

test("the panel is closed until legacy's action column opens it; it replaces Linked from", async () => {
  const { page, context } = await open()
  await threeNotes(page)
  await openNote(page, 'Lichen')
  assert.equal(await panel(page).count(), 0, 'the panel is open before it is asked for')
  assert.equal(await page.getByText('Linked from', { exact: true }).count(), 0, 'the old Linked from section is still there')
  const show = page.getByRole('button', { name: 'Show connections' })
  const column = show.locator('xpath=..')
  assert.equal(await style(column, 'backgroundColor'), 'rgb(243, 244, 246)')
  const b = await show.boundingBox()
  assert.ok(Math.abs(b.width - 40) <= 1 && Math.abs(b.height - 40) <= 1, `the button is ${b.width} x ${b.height}`)
  await show.click()
  await panel(page).waitFor({ timeout: 3000 })
  const h = panel(page).getByText('Connections', { exact: true })
  assert.equal(await style(h, 'fontSize'), '24px')
  assert.equal(await style(h, 'fontWeight'), '700')
  assert.equal(await style(h, 'color'), 'rgb(107, 114, 128)')
  await panel(page).getByRole('button', { name: 'Close connections panel' }).click()
  await page.waitForTimeout(900)
  assert.equal(await panel(page).isVisible().catch(() => false), false, 'the panel did not close')
  await context.close()
})

test('Links lists the notes this one links to and the notes linking here, as legacy pills that open them', async () => {
  const { page, context } = await open()
  await threeNotes(page)
  await openNote(page, 'Lichen')
  await page.getByRole('button', { name: 'Show connections' }).click()
  await panel(page).waitFor()
  const text = await panel(page).innerText()
  assert.match(text, /links from Lichen[\s\S]*Moss[\s\S]*links to Lichen[\s\S]*Fern/)
  const pill = panel(page).locator('.rounded-full', { hasText: 'Fern' }).first()
  assert.match(await pill.evaluate((el) => el.className), /ring-gray-300/)
  await pill.click()
  await page.waitForTimeout(400)
  assert.equal(await page.locator('#title').inputValue(), 'Fern')
  await context.close()
})

test("the tabs are legacy's: Links current on my-green, Tags on my-orange, and Tags lists the note's tags", async () => {
  const { page, context } = await open()
  await threeNotes(page)
  await openNote(page, 'Lichen')
  await page.getByRole('button', { name: 'Show connections' }).click()
  await panel(page).waitFor()
  const links = panel(page).getByRole('button', { name: 'Links', exact: true })
  assert.equal(await style(links, 'backgroundColor'), 'rgb(14, 144, 163)')
  await panel(page).getByRole('button', { name: 'Tags', exact: true }).click()
  await page.waitForTimeout(200)
  assert.equal(await style(panel(page).getByRole('button', { name: 'Tags', exact: true }), 'backgroundColor'), 'rgb(242, 122, 34)')
  assert.match(await panel(page).innerText(), /#field[\s\S]*#green/)
  await context.close()
})

test('on a phone the panel sits above the note, and the tabs are a select', async () => {
  const { page, context } = await open({ width: 390, height: 844 })
  await threeNotes(page)
  await openNote(page, 'Lichen')
  await page.getByRole('button', { name: 'Show connections' }).click()
  await panel(page).waitFor()
  await page.waitForTimeout(800)
  const p = await panel(page).boundingBox(), t = await page.locator('#title').boundingBox()
  assert.ok(p.y + p.height <= t.y + 1, `panel ${JSON.stringify(p)} is not above the title ${JSON.stringify(t)}`)
  assert.equal(await panel(page).locator('select').count(), 1)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await context.close()
})
