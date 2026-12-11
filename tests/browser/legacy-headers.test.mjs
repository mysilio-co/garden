// Characterization tests for the old app's page headers, measured in the old app (the `main` branch)
// signed in, and held against the new one. A garden's page uses the old GardenHeader: here the new
// Gardens page stands where the old garden page stood.
//
// Against the old app: GARDEN_PARITY_LEGACY=<its URL>, GARDEN_PARITY_LEGACY_IDP=<a Solid identity
// provider on this machine>, GARDEN_PARITY_LEGACY_LOGIN=<email>:<password> of a test account there,
// and GARDEN_PARITY_LEGACY_GARDEN=<the name of one of its gardens>. The sign-in below drives a
// Community Solid Server's own login and consent pages.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch } from './helpers.mjs'

const LEGACY = process.env.GARDEN_PARITY_LEGACY
const GREEN = 'rgb(14, 144, 163)'
// Boxes within a pixel: the two builds load Inter from different sources, so a text's width, and
// whatever sits beside it, can differ by one.
function near(actual, expected, label) {
  assert.ok(actual && actual.every((v, i) => Math.abs(v - expected[i]) <= 1), `${label}: ${actual} against ${expected}`)
}

let server, browser, base
before(async () => {
  browser = await launch()
  if (LEGACY) base = LEGACY
  else { server = await serve(); base = server.url }
})
after(async () => { await browser?.close(); server?.close() })

async function signInToLegacy(page) {
  const [email, password] = process.env.GARDEN_PARITY_LEGACY_LOGIN.split(':')
  const idp = process.env.GARDEN_PARITY_LEGACY_IDP
  await page.goto(`${base}/login`, { waitUntil: 'networkidle' })
  await page.locator('input').first().fill(idp)
  await page.getByRole('option', { name: idp }).last().click()
  await page.getByRole('button', { name: /^Next/ }).click()
  await page.locator('input[type=password]').waitFor({ timeout: 15000 })
  await page.locator('input[type=email], input[name=email]').first().fill(email)
  await page.locator('input[type=password]').first().fill(password)
  await page.locator('button[type=submit]').first().click()
  await page.getByRole('button', { name: /authorize/i }).click()
  await page.waitForURL((u) => String(u).startsWith(base), { timeout: 20000 })
  await page.waitForTimeout(3000)
  // The old app keeps its session in memory, so it moves on inside the page rather than by a new load.
  await page.evaluate(() => window.next.router.push('/'))
  await page.getByText(process.env.GARDEN_PARITY_LEGACY_GARDEN, { exact: true }).first().click()
  await page.waitForTimeout(4000)
}

async function openGardenPage(width) {
  // Signed in wide, where the garden's link shows in the sidebar, then set to the width under test.
  const context = await browser.newContext({ viewport: { width: LEGACY ? 1366 : width, height: 844 } })
  await context.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname
    return ['127.0.0.1', 'localhost', 'fonts.googleapis.com', 'fonts.gstatic.com'].includes(host) ? route.continue() : route.abort()
  })
  const page = await context.newPage()
  if (LEGACY) await signInToLegacy(page)
  else { await page.goto(`${base}/harness`); await page.getByRole('button', { name: 'New note' }).waitFor() }
  await page.setViewportSize({ width, height: 844 })
  await page.waitForTimeout(600)
  return { page, context }
}

// What the header holds, measured at the page's current width.
const measure = (page) => page.evaluate(() => {
  const vis = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden' }
  const box = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round) }
  const named = (name) => [...document.querySelectorAll('button')].filter(vis).find((b) => b.textContent.replace(/\s+/g, ' ').trim().startsWith(name))
  const newButton = named('New')
  let bar = newButton
  // The bar: the nearest painted ancestor of New that spans the page's column, not New's own background.
  while (bar && bar !== document.body) {
    const s = getComputedStyle(bar)
    const painted = s.backgroundColor !== 'rgba(0, 0, 0, 0)' || s.backgroundImage !== 'none'
    if (painted && bar.getBoundingClientRect().width >= window.innerWidth - 256) break
    bar = bar.parentElement
  }
  const texts = [...bar.querySelectorAll('*')].filter((e) => vis(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
  const title = texts.sort((a, b) => parseFloat(getComputedStyle(b).fontSize) - parseFloat(getComputedStyle(a).fontSize))[0]
  const ts = getComputedStyle(title)
  return {
    bar: { box: box(bar), color: getComputedStyle(bar).backgroundColor, image: getComputedStyle(bar).backgroundImage },
    title: { x: Math.round(title.getBoundingClientRect().x), y: Math.round(title.getBoundingClientRect().y), size: ts.fontSize, weight: ts.fontWeight, color: ts.color },
    opener: box([...document.querySelectorAll('button')].filter(vis).find((b) => /Open sidebar/.test(b.textContent))),
    newButton: box(newButton),
    search: box([...bar.querySelectorAll('input')].filter(vis)[0]),
  }
})

test("a garden's header is a solid my-green bar, not a gradient, at every width", async () => {
  for (const width of [390, 890, 1366]) {
    const { page, context } = await openGardenPage(width)
    const m = await measure(page)
    assert.deepEqual([m.bar.color, m.bar.image], [GREEN, 'none'], `the bar at ${width}`)
    await context.close()
  }
})

test("a garden's title: 36 px, black weight, white, 16 px from the bar's top and left edge", async () => {
  for (const [width, x] of [[390, 16], [890, 16], [1366, 272]]) {
    const { page, context } = await openGardenPage(width)
    const { title } = await measure(page)
    assert.deepEqual(title, { x, y: 16, size: '36px', weight: '900', color: 'rgb(255, 255, 255)' }, `the title at ${width}`)
    await context.close()
  }
})

test('below 640 px the search and New sit on a second row under the title, and the bar is 136 px tall', async () => {
  for (const width of [390, 639]) {
    const { page, context } = await openGardenPage(width)
    const m = await measure(page)
    near(m.opener, [width - 64, 16, 48, 48], `the menu button at ${width}`)
    near(m.search, [16, 80, 274, 40], `the search at ${width}`)
    near(m.newButton, [298, 80, 84, 40], `New at ${width}, 8 px after the search`)
    assert.equal(m.bar.box[3], 136, `the bar's height at ${width}`)
    await context.close()
  }
})

test('from 640 to 1023 px the search, New and the menu button share the title row', async () => {
  for (const width of [640, 890, 1023]) {
    const { page, context } = await openGardenPage(width)
    const m = await measure(page)
    near(m.opener, [width - 64, 16, 48, 48], `the menu button at ${width}`)
    near(m.newButton, [width - 156, 20, 84, 40], `New at ${width}`)
    near(m.search, [width - 438, 20, 274, 40], `the search at ${width}`)
    await context.close()
  }
})

test('from 1024 px there is no menu button, and the bar is 72 px tall with New and the search at its right', async () => {
  for (const width of [1024, 1366]) {
    const { page, context } = await openGardenPage(width)
    const m = await measure(page)
    assert.equal(m.opener, null, `a menu button shows at ${width}`)
    near(m.newButton, [width - 100, 16, 84, 40], `New at ${width}`)
    near(m.search, [width - 382, 16, 274, 40], `the search at ${width}`)
    assert.equal(m.bar.box[3], 72, `the bar's height at ${width}`)
    await context.close()
  }
})
