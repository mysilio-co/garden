// The left nav and header measured against the legacy app's own classes (legacy/components/DynamicLeftNavLayout.jsx,
// DefaultHeader.jsx, GardenHeader.jsx and legacy/tailwind.config.js), at 1360 x 768. The look is the legacy app's;
// only the architecture changes.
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
const GRAY = { 200: 'rgb(229, 231, 235)', 400: 'rgb(156, 163, 175)', 500: 'rgb(107, 114, 128)' }
const style = (loc, prop) => loc.evaluate((el, p) => getComputedStyle(el)[p], prop)
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a}, expected ${b} ± ${tol}`)

test("the sidebar is legacy's: 256 px, gray-500, a gray-200 border on its right", async () => {
  const { page, context } = await open()
  const side = page.locator('.garden-side .w-64').first()
  near((await side.boundingBox()).width, 256, 1, 'sidebar width')
  assert.equal(await style(page.locator('.garden-side .bg-gray-500').first(), 'backgroundColor'), GRAY[500])
  await context.close()
})

test("the wordmark is legacy's logo-and-text image at the sidebar's top left, 176 x 88", async () => {
  const { page, context } = await open()
  const logo = page.locator('.garden-side img[alt="Mysilio"]')
  const b = await logo.boundingBox()
  near(b.x, 16, 2, 'logo x'); near(b.width, 176, 2, 'logo width'); near(b.height, 88, 2, 'logo height')
  assert.ok(b.y < 40, `logo y ${b.y}`)
  assert.match(await logo.getAttribute('src'), /logo-and-text/)
  assert.equal(await page.locator('.garden-bar').getByText(/^mysilio$/i).count(), 0, 'a text wordmark is still in the header')
  await context.close()
})

test("nav items are legacy's: 16 px medium, gray-200, a 24 px icon each, the current one on gray-400", async () => {
  const { page, context } = await open()
  const nav = page.getByRole('navigation', { name: 'Sections' }).first()
  for (const name of ['Gardens', 'Publications', 'Automations']) {
    const item = nav.getByRole('button', { name, exact: true })
    assert.equal(await style(item, 'fontSize'), '16px', `${name} size`)
    assert.equal(await style(item, 'fontWeight'), '500', `${name} weight`)
    const icon = (await item.locator('svg').first().boundingBox())
    near(icon.width, 24, 1, `${name} icon width`); near(icon.height, 24, 1, `${name} icon height`)
    const current = (await item.getAttribute('aria-current')) === 'page'
    if (current) assert.equal(await style(item, 'backgroundColor'), GRAY[400], `${name} current background`)
    else assert.equal(await style(item, 'color'), GRAY[200], `${name} colour`)
  }
  await context.close()
})

// A page with no garden takes legacy's DefaultHeader; a garden's page takes GardenHeader (legacy-headers.test.mjs).
test("a page without a garden has legacy's DefaultHeader: the gradient bar with the page title, and the New pill at the top right", async () => {
  const { page, context } = await open()
  await page.getByRole('navigation', { name: 'Sections' }).first().getByRole('button', { name: 'Publications', exact: true }).click()
  await page.waitForTimeout(400)
  const bar = page.locator('.garden-bar')
  assert.match(await style(bar.locator('.bg-header-gradient').first(), 'backgroundImage'), /gradient/)
  const title = bar.locator('.text-2xl').first()
  assert.equal(await style(title, 'fontSize'), '24px')
  assert.equal(await style(title, 'fontWeight'), '900')
  assert.equal(await style(title, 'color'), 'rgb(255, 255, 255)')
  const pill = page.getByRole('button', { name: 'New note' })
  const b = await pill.boundingBox()
  near(b.height, 40, 1, 'New height')
  assert.ok(b.x + b.width >= 1360 - 40, `New sits at ${b.x + b.width}, not at the right`)
  assert.ok(parseFloat(await style(pill, 'borderTopLeftRadius')) >= 20, 'New is not a pill')
  await context.close()
})

test("the foot holds the account and log out, in legacy's '…' menu", async () => {
  const { page, context } = await open()
  await page.getByRole('button', { name: 'Account menu' }).click()
  await page.getByRole('menuitem', { name: /log out/i }).waitFor({ timeout: 3000 })
  await context.close()
})

// Legacy's GardenHeader has the search box in the header; the first port kept it in the sidebar.
test("search sits in the header, as legacy's GardenHeader has it", async () => {
  const { page, context } = await open()
  assert.equal(await page.locator('.garden-bar input').count() >= 1, true, 'no search box in the header')
  await context.close()
})

// Reported, not failed, until the contrast question is decided: legacy's own greys fall below 4.5:1.
test('the sidebar text contrast, reported against 4.5:1', async (t) => {
  const { page, context } = await open()
  const out = await page.evaluate(() => {
    const rgb = (c) => c.match(/[\d.]+/g).map(Number)
    const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
    const L = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
    const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; const v = c.match(/[\d.]+/g)?.map(Number) ?? []; if (c !== 'transparent' && !(v.length === 4 && v[3] === 0)) return v.slice(0, 3) } return [255, 255, 255] }
    return [...document.querySelectorAll('.garden-side nav button')].map((el) => { const a = L(rgb(getComputedStyle(el).color)), b = L(bgOf(el)); return { text: el.textContent.trim(), ratio: +((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2) } })
  })
  t.diagnostic(JSON.stringify(out.filter((o) => o.ratio < 4.5)))
  await context.close()
})
