import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, toGardens, ready } from './helpers.mjs'

const DID = 'did:plc:harnessharnessharnessxx'
const MAIN = `at:space/${DID}/garden.mysilio.space.garden/main`
const COMPOST = `at:space/${DID}/garden.mysilio.space.garden/compost`

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

async function open() {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  const page = await context.newPage()
  page.on('dialog', (d) => d.accept())
  await page.goto(`${server.url}/harness`)
  await ready(page)
  return { page, context }
}

const body = (page) => page.locator('.ProseMirror')
const titles = (page, space) => page.evaluate((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].map((r) => r.value?.title), space)
const record = (page, space, title) => page.evaluate(([s, t]) => [...(window.harnessSpaces.get(s)?.values() ?? [])].find((r) => r.value?.title === t), [space, title])

async function newNote(page, title, text) {
  await toGardens(page)
  await page.getByRole('button', { name: 'New note' }).click()
  await page.locator('#title').waitFor()
  await page.keyboard.type(title)
  await page.keyboard.press('Enter')
  if (text) await page.keyboard.type(text)
}

async function openByCard(page, title) {
  await toGardens(page)
  await page.locator('h3', { hasText: new RegExp(`^${title}$`) }).first().click()
  await page.locator('#title').waitFor()
  await page.waitForFunction((t) => document.querySelector('#title')?.value === t, title, { timeout: 5000 })
}

async function openFromCompost(page, title) {
  await page.getByRole('button', { name: /^Compost/ }).filter({ visible: true }).first().click()
  await page.locator('h3', { hasText: new RegExp(`^${title}$`) }).first().click()
  await page.waitForFunction((t) => document.querySelector('#title')?.value === t, title, { timeout: 5000 })
}

async function linkOpensMoss(page, where) {
  await openByCard(page, 'Field')
  await body(page).locator('a', { hasText: 'Moss' }).first().click({ modifiers: ['Control'] })
  await page.waitForFunction(() => document.querySelector('#title')?.value === 'Moss', null, { timeout: 5000 }).catch(() => {})
  assert.equal(await page.locator('#title').inputValue(), 'Moss', `the [[Moss]] link in Field didn't open Moss ${where}`)
}

async function linksPanelListsField(page, where) {
  await page.getByRole('button', { name: 'Show connections' }).click()
  const panel = page.getByRole('complementary', { name: 'Connections' })
  await panel.waitFor()
  await page.waitForTimeout(400)
  assert.match(await panel.innerText(), /links to Moss[\s\S]*Field/, `Moss's Links panel doesn't list Field ${where}`)
  await page.getByRole('button', { name: /close|hide/i }).filter({ visible: true }).first().click().catch(() => {})
}

async function addressOpensMoss(page, address, where) {
  await page.goto(`${server.url}/harness${address}`)
  await ready(page)
  await page.waitForFunction(() => document.querySelector('#title')?.value === 'Moss', null, { timeout: 8000 }).catch(() => {})
  assert.equal(await page.locator('#title').inputValue(), 'Moss', `Moss's own address didn't open Moss ${where}`)
}

test('a [[link]], the Links panel and a note\'s address all survive a move to the compost and back', async () => {
  const { page, context } = await open()
  await newNote(page, 'Moss', 'Green.')
  await page.waitForFunction((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].some((r) => r.value?.title === 'Moss'), MAIN, { timeout: 5000 })
  const mossAddress = await page.evaluate(() => location.hash)
  await newNote(page, 'Field', 'See [[Moss')
  await page.locator('.link-picker').waitFor()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(1500)
  const field = await record(page, MAIN, 'Field')
  const moss = await record(page, MAIN, 'Moss')
  const pointers = JSON.stringify(field.value).match(/"atURI":"[^"]*"/g) ?? []
  assert.deepEqual(pointers, [`"atURI":"at://${DID}/site.standard.document/${moss.rkey}"`], 'Field\'s link to Moss is not the document address alone')

  await linkOpensMoss(page, 'before the move')
  await linksPanelListsField(page, 'before the move')

  await openByCard(page, 'Moss')
  await page.getByRole('button', { name: 'Move to compost' }).click()
  await page.waitForFunction((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].some((r) => r.value?.title === 'Moss'), COMPOST, { timeout: 5000 })
  assert.ok(!(await titles(page, MAIN)).includes('Moss'), 'Moss is still in the garden after the move')
  assert.equal((await record(page, COMPOST, 'Moss')).rkey, moss.rkey, 'Moss changed its key when it moved')
  await linkOpensMoss(page, 'while it is in the compost')
  await linksPanelListsField(page, 'while it is in the compost')
  await addressOpensMoss(page, mossAddress, 'while it is in the compost')

  await page.getByRole('button', { name: 'Restore it' }).click()
  await page.waitForFunction((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].some((r) => r.value?.title === 'Moss'), MAIN, { timeout: 5000 })
  await toGardens(page)
  assert.ok(!(await titles(page, COMPOST)).includes('Moss'), 'Moss is still in the compost after Restore')
  assert.equal((await record(page, MAIN, 'Moss')).rkey, moss.rkey, 'Moss changed its key when it came back')
  await linkOpensMoss(page, 'after it came back')
  await linksPanelListsField(page, 'after it came back')
  await addressOpensMoss(page, mossAddress, 'after it came back')
  await context.close()
})

test('a note that links out keeps its link when it moves to the compost and back', async () => {
  const { page, context } = await open()
  await newNote(page, 'Moss', 'Green.')
  await newNote(page, 'Field', 'See [[Moss')
  await page.locator('.link-picker').waitFor()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(1500)
  await page.getByRole('button', { name: 'Move to compost' }).click()
  await page.waitForFunction((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].some((r) => r.value?.title === 'Field'), COMPOST, { timeout: 5000 })
  await openFromCompost(page, 'Field')
  await body(page).locator('a', { hasText: 'Moss' }).first().click({ modifiers: ['Control'] })
  await page.waitForFunction(() => document.querySelector('#title')?.value === 'Moss', null, { timeout: 5000 }).catch(() => {})
  assert.equal(await page.locator('#title').inputValue(), 'Moss', "Field's link didn't open Moss from the compost")
  await openFromCompost(page, 'Field')
  await page.getByRole('button', { name: 'Restore it' }).click()
  await page.waitForFunction((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].some((r) => r.value?.title === 'Field'), MAIN, { timeout: 5000 })
  await linkOpensMoss(page, 'after Field came back')
  await linksPanelListsField(page, 'after Field came back')
  await context.close()
})
