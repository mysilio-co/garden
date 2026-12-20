import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, toGardens, openPublish, ready, openFromGarden } from './helpers.mjs'

const MOST_WORDS = 4
const KEPT = [
  "This browser won't keep notes.",
  'Kept in this browser only.',
  'Edit name, address or description',
  'Give the publication a name.',
  /^Last Edited: /,
  /^Field notes\S* · \d+ notes?$/,
  /^Publish the site for Field notes(Not running)?$/,
]
const kept = (t) => KEPT.some((k) => (typeof k === 'string' ? k === t : k.test(t)))

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

async function open({ query = '', init } = {}) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  if (init) await context.addInitScript(init)
  const page = await context.newPage()
  await page.goto(`${server.url}/harness${query}`)
  return { page, context }
}

const navButton = (page, name) => page.getByRole('navigation', { name: 'Sections' }).first().getByRole('button', { name, exact: true })

async function newNote(page, title, text) {
  await toGardens(page)
  await page.getByRole('button', { name: 'New note' }).click()
  await page.locator('#title').waitFor()
  await page.keyboard.type(title)
  await page.keyboard.press('Enter')
  await page.keyboard.type(text)
  await page.waitForTimeout(600)
}

async function explainers(page) {
  await page.waitForTimeout(800)
  const blocks = await page.evaluate(() => {
    const skip = '.ProseMirror, .chat-message, input, textarea, select, pre, code, [contenteditable="true"], script, style, noscript, svg, title'
    const shown = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0 }
    const blockOf = (el) => { while (el && el !== document.body && getComputedStyle(el).display.startsWith('inline')) el = el.parentElement; return el }
    const texts = new Map()
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement
      if (!el || !n.textContent.trim() || el.closest(skip) || !shown(el)) continue
      const block = blockOf(el)
      texts.set(block, (texts.get(block) ?? '') + n.textContent)
    }
    return [...texts.values()].map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean)
  })
  const sentences = (t) => t.split(/[.!?](?:\s|$)/).filter((s) => s.trim()).length
  const words = (t) => t.split(' ').length
  return [...new Set(blocks)].filter((t) => !kept(t) && (words(t) > MOST_WORDS || sentences(t) > 1))
}

function screens() {
  const found = []
  const look = async (page, where) => { for (const line of await explainers(page)) found.push(`${where}: ${line}`) }
  look.none = () => assert.deepEqual(found, [], `explanatory copy:\n${found.join('\n')}`)
  return look
}

test('the login page explains nothing', async () => {
  const look = screens()
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  const page = await context.newPage()
  await page.goto(`${server.url}/`)
  await page.getByText('Welcome to').waitFor()
  await look(page, 'the login page')
  look.none()
  await context.close()
})

test("an empty garden's page, the nav and its foot explain nothing", async () => {
  const look = screens()
  const { page, context } = await open()
  await ready(page)
  await toGardens(page)
  await look(page, 'the empty garden')
  look.none()
  await context.close()
})

test("a note, the garden's page with its card, the connections and the cover dialog explain nothing", async () => {
  const look = screens()
  const { page, context } = await open()
  await ready(page)
  await newNote(page, 'Moss', 'Green.')
  await look(page, 'a note')
  await page.getByRole('button', { name: 'Cover image', exact: true }).click()
  await page.getByRole('dialog').waitFor()
  await look(page, 'the cover dialog')
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Show connections', exact: true }).click()
  await page.getByRole('complementary', { name: 'Connections' }).waitFor()
  await look(page, 'the connections panel')
  await toGardens(page)
  await look(page, "the garden's page with a card")
  look.none()
  await context.close()
})

test('search explains nothing', async () => {
  const look = screens()
  const { page, context } = await open()
  await ready(page)
  await newNote(page, 'Moss', 'Green.')
  await toGardens(page)
  await page.getByPlaceholder('Search').filter({ visible: true }).first().fill('Mo')
  await page.waitForTimeout(600)
  await look(page, 'the search panel')
  look.none()
  await context.close()
})

test('the Publish dialog, Publications and Automations explain nothing, empty or with a publication', async () => {
  const look = screens()
  const { page, context } = await open()
  await ready(page)
  await openFromGarden(page, 'Publications')
  await look(page, 'Publications, empty')
  await openFromGarden(page, 'Automations')
  await look(page, 'Automations, empty')
  await newNote(page, 'Moss', 'Green.')
  await openPublish(page, 'A publication…')
  await page.getByLabel('Name', { exact: true }).waitFor()
  await look(page, 'the Publish dialog')
  await page.getByLabel('Name', { exact: true }).fill('Field notes')
  await page.getByLabel('Web address').fill('https://example.test/blog')
  await page.locator('.dialog').getByRole('button', { name: 'Publish', exact: true }).click()
  await page.getByRole('button', { name: 'Done' }).waitFor()
  await look(page, 'the Publish dialog after publishing')
  await page.getByRole('button', { name: 'Done' }).click()
  await openFromGarden(page, 'Publications')
  await look(page, 'Publications, with one')
  await page.locator('main').getByRole('button', { name: 'Field notes' }).first().click()
  await look(page, 'a publication')
  await openFromGarden(page, 'Automations')
  await look(page, 'Automations, with a publication')
  look.none()
  await context.close()
})

test('Repositories and the compost explain nothing', async () => {
  const look = screens()
  const { page, context } = await open()
  await ready(page)
  await openFromGarden(page, 'Repositories')
  await look(page, 'Repositories')
  await navButton(page, 'Compost').click()
  await look(page, 'the compost')
  look.none()
  await context.close()
})

test('a server without private gardens, a browser that keeps no notes, and offline explain nothing', async () => {
  const look = screens()
  const held = await open({ query: '?spaces=404' })
  await ready(held.page)
  await held.page.waitForTimeout(1500)
  await look(held.page, 'a server without private gardens')
  await held.context.close()

  const refused = await open({ init: () => { indexedDB.open = () => { throw new Error('this browser keeps no notes') } } })
  await refused.page.waitForTimeout(2500)
  await look(refused.page, 'a browser that keeps no notes')
  await refused.context.close()

  const { page, context } = await open()
  await ready(page)
  await newNote(page, 'Oak', 'First words.')
  await page.evaluate(() => window.harnessOffline(true))
  await page.keyboard.type(' More.')
  await page.waitForTimeout(1800)
  await look(page, 'a note edited offline')
  look.none()
  await context.close()
})

test("a garden's site header, the website builder and the garden's settings explain nothing", async () => {
  const look = screens()
  const { page, context } = await open()
  await ready(page)
  await toGardens(page)
  await look(page, "the garden's page with its site header")
  await page.evaluate(() => { location.hash = '#/website' })
  await page.getByRole('region', { name: 'Website builder' }).waitFor()
  await look(page, 'the website builder')
  await page.evaluate(() => { location.hash = '#/settings' })
  await page.getByRole('heading', { name: /settings$/ }).waitFor()
  await look(page, "the garden's settings")
  await page.getByRole('button', { name: 'New repository', exact: true }).click()
  await page.getByRole('form', { name: 'New repository' }).waitFor()
  await look(page, 'the New repository form')
  look.none()
  await context.close()
})

test('the chat with an agent listed and a message sent explains nothing', async () => {
  const look = screens()
  const { page, context } = await open()
  await ready(page)
  await toGardens(page)
  await page.locator('.garden-band').getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Agent id').fill('did:plc:harnessagentagentagentxx')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: 'Remove did:plc:harnessagentagentagentxx' }).waitFor()
  await look(page, "the garden's settings with an agent")
  await page.locator('.garden-band').getByRole('button', { name: 'Website', exact: true }).click()
  await page.getByRole('complementary', { name: 'Chat' }).waitFor()
  await look(page, 'the chat, empty')
  await page.getByLabel('Message', { exact: true }).fill('Please add an about page.')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.locator('.chat-mine').waitFor({ timeout: 10000 })
  await look(page, 'the chat with a message')
  look.none()
  await context.close()
})
