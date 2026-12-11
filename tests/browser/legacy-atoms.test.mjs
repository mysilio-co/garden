// Garden's atoms measured against the legacy app's own: buttons.jsx, Modal.jsx, inputs.jsx and the Plate toolbar,
// with legacy/tailwind.config.js's colours, at 1360 x 768 and 390 x 844.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, toGardens, openPublish, ready } from './helpers.mjs'

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })
async function open(viewport) {
  const context = await browser.newContext({ viewport })
  const page = await context.newPage()
  await page.goto(`${server.url}/harness`)
  await ready(page)
  return { page, context }
}
const MY_GREEN = 'rgb(14, 144, 163)', GRAY_50 = 'rgb(249, 250, 251)'
const style = (loc, prop) => loc.evaluate((el, p) => getComputedStyle(el)[p], prop)
const classes = (loc) => loc.evaluate((el) => el.className)
const SIZES = [{ width: 1360, height: 768 }, { width: 390, height: 844 }]

async function noteWithLink(page) {
  await toGardens(page); await page.getByRole('button', { name: 'New note' }).click()
  await page.locator('#title').waitFor()
  await page.keyboard.type('Moss')
  await page.keyboard.press('Enter')
  await page.keyboard.type('On the oak.')
  await page.waitForTimeout(300)
}

for (const viewport of SIZES) {
  test(`at ${viewport.width}: the main action is legacy's filled button, 40 px, my-green ring`, async () => {
    const { page, context } = await open(viewport)
    await noteWithLink(page)
    // The note's Publish is now the old NoteHeader's menu; the main action is the Publish dialog's own button.
    await openPublish(page, 'A publication…')
    await page.locator('#pub-name').fill('Field notes')
    await page.locator('#pub-url').fill('https://alice.test')
    await page.waitForTimeout(200)
    const publish = page.locator('.dialog').getByRole('button', { name: 'Publish', exact: true })
    const c = await classes(publish)
    for (const k of ['btn-md', 'btn-filled', 'btn-square', 'h-10', 'ring-my-green', 'text-my-green']) assert.match(c, new RegExp(`(^| )${k}( |$)`), `Publish lacks ${k}: ${c}`)
    assert.ok(Math.abs((await publish.boundingBox()).height - 40) <= 1, 'Publish is not 40 px tall')
    await context.close()
  })

  test(`at ${viewport.width}: the Publish dialog is legacy's Modal: my-green title bar, gray-50 footer, Cancel before the action`, async () => {
    const { page, context } = await open(viewport)
    await noteWithLink(page)
    await openPublish(page, 'A publication…')
    const dialog = page.locator('.dialog')
    await dialog.waitFor()
    assert.equal(await style(dialog.locator('.bg-my-green').first(), 'backgroundColor'), MY_GREEN)
    assert.ok(await dialog.locator('.bg-my-green #pub-title, #pub-title').count() >= 1, 'the title is missing')
    const footer = dialog.locator('.bg-gray-50').last()
    assert.equal(await style(footer, 'backgroundColor'), GRAY_50)
    const names = await footer.locator('button').evaluateAll((bs) => bs.map((b) => b.textContent.trim()))
    assert.ok(names.indexOf('Cancel') >= 0 && names.indexOf('Cancel') < names.findIndex((n) => /^(Publish|Continue)/.test(n)), `footer order: ${names.join(', ')}`)
    const box = await dialog.boundingBox()
    assert.ok(box.x >= 0 && box.x + box.width <= viewport.width && box.y >= 0 && box.y + box.height <= viewport.height + 1, `dialog off screen: ${JSON.stringify(box)}`)
    await context.close()
  })

  test(`at ${viewport.width}: the editor's toolbar uses legacy's Plate buttons, and a pressed tool says so`, async () => {
    const { page, context } = await open(viewport)
    await noteWithLink(page)
    const tools = page.locator('button[data-tool]')
    assert.ok(await tools.count() >= 6, 'too few tools')
    for (const c of await tools.evaluateAll((bs) => bs.map((b) => b.className))) assert.match(c, /slate-ToolbarButton/, `a tool lacks slate-ToolbarButton: ${c}`)
    await page.locator('.ProseMirror').click()
    await page.keyboard.press('End')
    await page.keyboard.down('Shift'); for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft'); await page.keyboard.up('Shift')
    await page.keyboard.press('Control+b')
    const bold = page.locator('button[data-tool][aria-label^="Bold"]')
    assert.equal(await bold.getAttribute('aria-pressed'), 'true')
    assert.match(await classes(bold), /slate-ToolbarButton-active/)
    await context.close()
  })
}

test("the publication form's fields are legacy's inputs, and a problem shows in legacy's error line", async () => {
  const { page, context } = await open({ width: 1360, height: 768 })
  await noteWithLink(page)
  await openPublish(page, 'A publication…')
  for (const id of ['#pub-name', '#pub-url', '#pub-description']) assert.match(await classes(page.locator(id)), /(^| )ipt( |$)/, `${id} is not legacy's .ipt`)
  await page.locator('#pub-name').fill('Field notes')
  await page.locator('#pub-url').fill('not a web address')
  await page.locator('.ipt-error-message').first().waitFor({ timeout: 3000 })
  await context.close()
})

// Reported, not failed, until the contrast question is decided: legacy's my-green text on white is below 4.5:1.
test('legacy colour contrast on the atoms, reported against 4.5:1', async (t) => {
  const { page, context } = await open({ width: 1360, height: 768 })
  await noteWithLink(page)
  const out = await page.evaluate(() => {
    const rgb = (c) => c.match(/[\d.]+/g).map(Number)
    const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
    const L = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
    const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; const v = c.match(/[\d.]+/g)?.map(Number) ?? []; if (c !== 'transparent' && !(v.length === 4 && v[3] === 0)) return v.slice(0, 3) } return [255, 255, 255] }
    return [...document.querySelectorAll('main button, main a')].filter((el) => el.textContent.trim()).map((el) => { const a = L(rgb(getComputedStyle(el).color)), b = L(bgOf(el)); return { text: el.textContent.trim().slice(0, 24), ratio: +((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2) } }).filter((o) => o.ratio < 4.5)
  })
  t.diagnostic(JSON.stringify(out))
  await context.close()
})
