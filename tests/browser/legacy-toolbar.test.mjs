// Characterization tests for the editor's toolbar in the old app (the `main` branch): its controls, their
// size and order, and the link control. Measured in the old app signed in, on a note, and held against this
// app's toolbar. The editor underneath stays this app's. Against the old app: the variables in legacy-rig.mjs.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch } from './helpers.mjs'
import { LEGACY, openGardenPage, makeNote } from './legacy-rig.mjs'

let server, browser, base
before(async () => {
  browser = await launch()
  if (LEGACY) base = LEGACY
  else { server = await serve(); base = server.url }
})
after(async () => { await browser?.close(); server?.close() })

async function openNote(width) {
  const { page, context } = await openGardenPage(browser, base, 1366)
  if (LEGACY && (await page.locator('h3', { hasText: /^Moss$/ }).count())) {
    await page.locator('h3', { hasText: /^Moss$/ }).click()
    await page.waitForTimeout(4000)
  } else await makeNote(page, 'Moss')
  await page.setViewportSize({ width, height: 844 })
  await page.waitForTimeout(700)
  return { page, context }
}

// The toolbar's controls: the old app's Plate ToolbarButtons, or this app's.
const controls = (page) => page.evaluate(() =>
  [...document.querySelectorAll('[data-testid="ToolbarButton"], .slate-ToolbarButton')]
    .filter((e) => e.getBoundingClientRect().width > 0)
    .map((e) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round) }))

test('the toolbar has 13 controls, 28 by 24 px, side by side in one row at 1366 px', async () => {
  const { page, context } = await openNote(1366)
  const cs = await controls(page)
  assert.equal(cs.length, 13, `the toolbar has ${cs.length} controls`)
  for (const c of cs) assert.deepEqual(c.slice(2), [28, 24], `a control is ${c[2]} by ${c[3]}`)
  for (let i = 1; i < cs.length; i++) {
    assert.equal(cs[i][1], cs[0][1], `control ${i + 1} isn't on the first row`)
    assert.equal(cs[i][0] - cs[i - 1][0], 28, `control ${i + 1} isn't 28 px after control ${i}`)
  }
  await context.close()
})

test('on a phone the toolbar wraps after its eighth control', async () => {
  const { page, context } = await openNote(390)
  const cs = await controls(page)
  const firstRow = cs.filter((c) => c[1] === cs[0][1])
  assert.equal(firstRow.length, 8, `${firstRow.length} controls on the first row`)
  await context.close()
})

test('the eighth control makes a link: with words selected it asks for the address', async () => {
  const { page, context } = await openNote(1366)
  const editor = page.locator('[contenteditable="true"]').last()
  await editor.click()
  await page.keyboard.type('Oak')
  await page.keyboard.press('Shift+Home')
  let asked = null
  page.once('dialog', async (d) => { asked = d.type(); await d.dismiss() })
  const [x, y, w, h] = (await controls(page))[7]
  await page.mouse.click(x + w / 2, y + h / 2)
  await page.waitForTimeout(800)
  const asks = asked ?? (await page.locator('input[type="url"], input[placeholder*="ttp"], input[placeholder*="ink"]').count() ? 'field' : null)
  assert.ok(asks, 'no prompt or field for the address')
  await context.close()
})

// The link control's form and bar, as the old app's (Plate's floating link form).
async function linkFormAfterControl(page) {
  const editor = page.locator('[contenteditable="true"]').last()
  await editor.click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('Grows on oak')
  await page.keyboard.press('Shift+Home')
  const [x, y, w, h] = (await controls(page))[7]
  await page.mouse.click(x + w / 2, y + h / 2)
  await page.waitForTimeout(800)
}
const visibleInput = (page, placeholder) => page.locator(`input[placeholder="${placeholder}"]`).filter({ visible: true })

test("the link control opens a floating form: 'Paste link' focused, then 'Text to display', each 288 by 32", async () => {
  const { page, context } = await openNote(1366)
  await linkFormAfterControl(page)
  for (const ph of ['Paste link', 'Text to display']) {
    const b = await visibleInput(page, ph).boundingBox()
    assert.ok(b, `no '${ph}' field`)
    assert.deepEqual([Math.round(b.width), Math.round(b.height)], [288, 32], `'${ph}' is ${b.width} by ${b.height}`)
  }
  assert.equal(await visibleInput(page, 'Paste link').evaluate((e) => e === document.activeElement), true, "'Paste link' isn't focused")
  await context.close()
})

test('an address and Enter make a link to it, underlined in my-purple', async () => {
  const { page, context } = await openNote(1366)
  await linkFormAfterControl(page)
  await page.keyboard.type('https://oak.example')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(800)
  const link = page.locator('[contenteditable] a[href="https://oak.example"]').first()
  assert.equal(await link.count(), 1, 'no link to the address')
  assert.deepEqual(await link.evaluate((a) => [getComputedStyle(a).color, getComputedStyle(a).textDecorationLine]), ['rgb(148, 76, 125)', 'underline'])
  await context.close()
})

test('inside a link a bar offers Edit link, Open link in a new tab, and unlinking', async () => {
  const { page, context } = await openNote(1366)
  await linkFormAfterControl(page)
  await page.keyboard.type('https://oak.example')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(800)
  await page.locator('[contenteditable] a[href="https://oak.example"]').first().click()
  await page.waitForTimeout(800)
  assert.equal(await page.getByRole('button', { name: 'Edit link' }).filter({ visible: true }).count(), 1, 'no Edit link')
  const open = page.getByRole('link', { name: 'Open link in a new tab' }).filter({ visible: true })
  assert.equal(await open.count(), 1, 'no Open link in a new tab')
  assert.equal(await open.getAttribute('target'), '_blank')
  // The old unlink button is an icon beside the open link.
  const after = await page.evaluate(() => {
    const o = [...document.querySelectorAll('a')].find((a) => a.textContent.includes('Open link in a new tab') || a.getAttribute('aria-label') === 'Open link in a new tab' || a.title === 'Open link in a new tab')
    const n = o && o.parentElement && [...o.parentElement.querySelectorAll('button')].filter((b) => b.getBoundingClientRect().x > o.getBoundingClientRect().x)
    return n ? n.length : 0
  })
  assert.ok(after >= 1, 'no unlink button after Open link')
  await context.close()
})

test('after every link a 16 px external-link icon opens it in a new tab', async () => {
  const { page, context } = await openNote(1366)
  await linkFormAfterControl(page)
  await page.keyboard.type('https://oak.example')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(800)
  const icon = await page.evaluate(() => {
    const a = [...document.querySelectorAll('[contenteditable] a[href="https://oak.example"]')].find((x) => x.querySelector('svg') && !x.textContent.trim())
    if (!a) return null
    const s = a.querySelector('svg').getBoundingClientRect()
    return { target: a.getAttribute('target'), size: [Math.round(s.width), Math.round(s.height)] }
  })
  assert.ok(icon, 'no icon link after the link')
  assert.deepEqual(icon, { target: '_blank', size: [16, 16] })
  await context.close()
})
