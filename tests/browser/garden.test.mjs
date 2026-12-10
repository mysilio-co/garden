// Garden in a real browser, one test per fault found so far. Each test opens the harness page
// (app/harness/page.harness.tsx: Garden, signed in to a made-up server) in a fresh browser context,
// so every test starts with an empty garden. Run with `npm run test:browser`.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch } from './helpers.mjs'

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

async function open(viewport = { width: 1360, height: 768 }) {
  const context = await browser.newContext({ viewport })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(`${server.url}/harness`)
  await page.getByRole('button', { name: 'New note' }).waitFor()
  return { page, context, errors }
}
const active = (page) => page.evaluate(() => document.activeElement?.id || String(document.activeElement?.className ?? ''))
const body = (page) => page.locator('.ProseMirror')

async function newNote(page, title) {
  await page.getByRole('button', { name: 'New note' }).click()
  await page.locator('#title').waitFor()
  if (title) await page.keyboard.type(title)
}

// Found in a play test, fixed in e707f63: a title typed and never left was lost on reload.
test('a title is saved as it is typed', async () => {
  const { page, context } = await open()
  await newNote(page, 'Moss')
  await page.waitForTimeout(400)
  await page.reload()
  await page.locator('#title').waitFor()
  assert.equal(await page.locator('#title').inputValue(), 'Moss')
  await context.close()
})

// Found in a play test, fixed in e707f63: focus stayed on the button that was pressed.
test('focus follows navigation: the title after New note, the heading after Today', async () => {
  const { page, context } = await open()
  await newNote(page)
  assert.equal(await active(page), 'title')
  await page.keyboard.type('Kept')
  await page.getByRole('button', { name: 'Today' }).click()
  await page.waitForTimeout(100)
  assert.equal(await active(page), 'view-heading')
  await context.close()
})

// Found in a play test, fixed in e707f63: a New note left untouched stayed as an Untitled note.
test('a New note left with no title and no text is not kept', async () => {
  const { page, context } = await open()
  await newNote(page)
  await page.getByRole('button', { name: 'Today' }).click()
  await page.waitForTimeout(300)
  assert.equal(await page.locator('.side-list').getByText('Untitled').count(), 0)
  await context.close()
})

// Found in a play test, fixed in e707f63: at phone width the note list was 65 px tall.
test('at 390 px the note list shows several notes', async () => {
  const { page, context } = await open({ width: 390, height: 844 })
  for (let i = 0; i < 8; i++) { await newNote(page, `Note ${i}`); await page.waitForTimeout(50) }
  const h = await page.locator('.side-list').evaluate((el) => el.clientHeight)
  assert.ok(h >= 200, `note list is ${h} px tall`)
  await context.close()
})

// Found in a play test, fixed in e707f63: near the bottom of a phone screen the [[ picker opened
// below the cursor, under the on-screen keyboard.
test('low on a phone screen the [[ picker opens above the cursor', async () => {
  const { page, context } = await open({ width: 390, height: 844 })
  await newNote(page, 'Long')
  await body(page).click()
  for (let i = 0; i < 14; i++) await page.keyboard.press('Enter')
  await page.keyboard.type('[[Fe')
  const picker = page.locator('.link-picker')
  await picker.waitFor()
  const caret = await page.evaluate(() => window.getSelection().getRangeAt(0).getBoundingClientRect().top)
  const box = await picker.boundingBox()
  assert.ok(caret > 844 * 0.55, `the caret is low enough to test (${caret})`)
  assert.ok(box.y + box.height <= caret, `picker bottom ${box.y + box.height} is above the caret at ${caret}`)
  await context.close()
})

// Found in a play test, fixed in e707f63: every toolbar button was a Tab stop (13 of them).
test('the toolbar is one Tab stop', async () => {
  const { page, context } = await open()
  await newNote(page, 'Tabs')
  await page.locator('#tags').focus()
  await page.keyboard.press('Tab')
  assert.match(await active(page), /\btool\b/)
  await page.keyboard.press('Tab')
  assert.match(await active(page), /ProseMirror/)
  await context.close()
})

// Found in a play test, fixed in e707f63: choosing a link before an existing space added a second one.
test('a link chosen before a space adds no second space', async () => {
  const { page, context } = await open()
  await newNote(page, 'Spaces')
  await body(page).click()
  await page.keyboard.type('See later')
  for (let i = 0; i < ' later'.length; i++) await page.keyboard.press('ArrowLeft')
  await page.keyboard.type(' [[Moss')
  await page.locator('.link-picker').waitFor()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(100)
  assert.equal((await body(page).innerText()).trim(), 'See Moss later')
  await context.close()
})

// Found while building (ae4aa81, before its commit): a plain click on a link left the note, so
// a link's words couldn't be edited. Only Ctrl+click (Cmd+click on a Mac) opens the linked note.
test('a plain click on a link stays in the note; Ctrl+click opens the linked note', async () => {
  const { page, context } = await open()
  await newNote(page, 'Source')
  await body(page).click()
  await page.keyboard.type('See [[Target')
  await page.locator('.link-picker').waitFor()
  await page.keyboard.press('Enter')
  const here = page.url()
  const link = page.locator('.ProseMirror a').first()
  await link.click()
  await page.waitForTimeout(200)
  assert.equal(page.url(), here)
  await link.click({ modifiers: ['Control'] })
  await page.waitForTimeout(300)
  assert.notEqual(page.url(), here)
  assert.equal(await page.locator('#title').inputValue(), 'Target')
  await context.close()
})

// Found replaying Publish, fixed in 5bb11c1: the dialog opened with focus on Publish, and links
// to unpublished notes went out with their addresses.
test('Publish opens on Cancel, and by default links to unpublished notes go out as plain text', async () => {
  const { page, context } = await open()
  await newNote(page, 'Lichen')
  await body(page).click()
  await page.keyboard.type('See [[Symbiosis')
  await page.locator('.link-picker').waitFor()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: 'Publish…' }).click()
  await page.getByRole('button', { name: 'Publish', exact: true }).waitFor()
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Cancel')
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await page.waitForFunction(() => window.harnessCalls.some((c) => c.path.includes('putRecord')))
  const put = await page.evaluate(() => window.harnessCalls.find((c) => c.path.includes('putRecord')).body)
  const json = JSON.stringify(put.record)
  assert.doesNotMatch(json, /atMention/)
  assert.match(json, /See Symbiosis/)
  await context.close()
})

// Found checking for the iPhone Duo, fixed in f6d098e: at 320 px the handle wrapped mid-word and
// Sign out broke onto two lines.
test('at 320 px the header stays on one line', async () => {
  const { page, context } = await open({ width: 320, height: 700 })
  const bar = await page.locator('.garden-bar').boundingBox()
  const out = await page.getByRole('button', { name: 'Sign out' }).boundingBox()
  assert.ok(bar.height <= 60, `header is ${bar.height} px tall`)
  assert.ok(out.height <= 40, `Sign out is ${out.height} px tall`)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320)
  await context.close()
})

// Found checking for the iPhone Duo, fixed in f6d098e: Enter in a title left focus nowhere, so
// the words typed next were lost.
test('Enter in a title moves into the text, and the words typed next are kept', async () => {
  const { page, context } = await open()
  await newNote(page, 'Moss')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Body words here.')
  await page.waitForTimeout(600)
  await page.reload()
  await page.locator('#title').waitFor()
  assert.equal(await page.locator('#title').inputValue(), 'Moss')
  assert.equal((await body(page).innerText()).trim(), 'Body words here.')
  await context.close()
})
