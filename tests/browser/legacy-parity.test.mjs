// Characterization tests: what the old app (the `main` branch) does, measured in a browser, held
// against the new one. Each test first passed against the old app, built and served locally, with
// GARDEN_PARITY_LEGACY=<its URL>; without that variable the same tests run against this app's harness.
// Covered here: the left nav collapsing below 1024 px, and the login screen.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch } from './helpers.mjs'

const LEGACY = process.env.GARDEN_PARITY_LEGACY
// The old app's nav is on every page; signed out, its home is one. Its login is /login.
const NAV_PAGE = LEGACY ? '/' : '/harness'
const LOGIN_PAGE = LEGACY ? '/login' : '/'
const GREY_500 = 'rgb(107, 114, 128)'

let server, browser, base
before(async () => {
  browser = await launch()
  if (LEGACY) base = LEGACY
  else { server = await serve(); base = server.url }
})
after(async () => { await browser?.close(); server?.close() })

async function open(path, width, height = 844) {
  const context = await browser.newContext({ viewport: { width, height } })
  // Nothing leaves the machine; the old app's web fonts come from Google Fonts, so those may load.
  await context.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname
    return ['127.0.0.1', 'localhost', 'fonts.googleapis.com', 'fonts.gstatic.com'].includes(host) ? route.continue() : route.abort()
  })
  const page = await context.newPage()
  await page.goto(base + path, { waitUntil: 'networkidle' })
  await page.waitForTimeout(500)
  return { page, context }
}
const box = async (locator) => {
  const b = await locator.boundingBox()
  return b && [b.x, b.y, b.width, b.height].map(Math.round)
}
const opener = (page) => page.getByRole('button', { name: 'Open sidebar' }).filter({ visible: true })
const staticLogo = (page) => page.locator('img[alt="Mysilio"]').filter({ visible: true })
// The grey column that holds a logo: its nearest ancestor painted gray-500.
const columnOf = (logo) => logo.evaluate((el, grey) => {
  for (let e = el; e; e = e.parentElement) if (getComputedStyle(e).backgroundColor === grey) {
    const b = e.getBoundingClientRect(); return [b.x, b.width].map(Math.round)
  }
  return null
}, GREY_500)

test('at 1024 px and wider the sidebar stays open beside the page: 256 px of grey, the logo at its top, no menu button', async () => {
  for (const width of [1024, 1366]) {
    const { page, context } = await open(NAV_PAGE, width)
    const logo = staticLogo(page).first()
    assert.equal(await logo.isVisible(), true, `no sidebar logo at ${width}`)
    assert.deepEqual(await columnOf(logo), [0, 256], `the sidebar column at ${width}`)
    assert.deepEqual(await box(logo), [16, 0, 176, 88], `the logo at ${width}`)
    assert.equal(await opener(page).count(), 0, `a menu button shows at ${width}`)
    await context.close()
  }
})

// Where the button sits depends on the page's header (the old app has three), so its place is tested with each header.
test('below 1024 px the sidebar hides behind one menu button, 48 px square, in the header', async () => {
  for (const width of [390, 640, 890, 1023]) {
    const { page, context } = await open(NAV_PAGE, width)
    assert.equal(await staticLogo(page).count(), 0, `the sidebar shows at ${width}`)
    assert.equal(await opener(page).count(), 1, `menu buttons at ${width}`)
    const [, y, w, h] = await box(opener(page))
    assert.ok(w === 48 && h === 48 && y + h <= 80, `the menu button at ${width}: ${w} by ${h} at y ${y}`)
    await context.close()
  }
})

test('the menu button slides a 320 px sidebar in over a grey overlay, with its close button focused and ringed in white', async () => {
  for (const width of [390, 890]) {
    const { page, context } = await open(NAV_PAGE, width)
    await opener(page).click()
    await page.waitForTimeout(600)
    const dialog = page.getByRole('dialog')
    assert.equal(await dialog.isVisible(), true, `no sidebar dialog at ${width}`)
    assert.deepEqual(await columnOf(dialog.locator('img[alt="Mysilio"]').first()), [0, 320], `the slid-in sidebar at ${width}`)
    const overlay = await page.evaluate(([x, y]) => getComputedStyle(document.elementFromPoint(x, y)).backgroundColor, [width - 5, 400])
    assert.equal(overlay, 'rgba(75, 85, 99, 0.75)', `the overlay at ${width}`)
    const close = dialog.getByRole('button', { name: 'Close sidebar' })
    assert.deepEqual(await box(close), [327, 8, 40, 40], `the close button at ${width}`)
    assert.equal(await close.evaluate((el) => el === document.activeElement), true, `the close button isn't focused at ${width}`)
    const ring = await close.evaluate((el) => getComputedStyle(el).boxShadow)
    assert.match(ring, /rgb\(255, 255, 255\) 0px 0px 0px 2px inset/, `the close button's ring at ${width}`)
    await context.close()
  }
})

test('the slid-in sidebar closes by its close button, by Escape, and by a click on the overlay', async () => {
  const { page, context } = await open(NAV_PAGE, 890)
  const dialog = page.getByRole('dialog')
  const ways = {
    'the close button': () => dialog.getByRole('button', { name: 'Close sidebar' }).click(),
    'Escape': () => page.keyboard.press('Escape'),
    'a click on the overlay': () => page.mouse.click(885, 400),
  }
  for (const [way, act] of Object.entries(ways)) {
    await opener(page).click()
    await page.waitForTimeout(600)
    assert.equal(await dialog.isVisible(), true, `the sidebar didn't open before trying ${way}`)
    await act()
    await page.waitForTimeout(600)
    assert.equal(await dialog.isVisible().catch(() => false), false, `the sidebar stayed open after ${way}`)
  }
  await context.close()
})

test('the sidebar slides in from the left rather than appearing at once', async () => {
  const { page, context } = await open(NAV_PAGE, 890)
  await opener(page).click()
  await page.waitForTimeout(60)
  const early = await page.getByRole('dialog').locator('img[alt="Mysilio"]').first().boundingBox()
  await page.waitForTimeout(600)
  const late = await page.getByRole('dialog').locator('img[alt="Mysilio"]').first().boundingBox()
  assert.ok(early && early.x < 0, `60 ms after the click the sidebar's logo was already at x ${early?.x}`)
  assert.equal(Math.round(late.x), 16)
  await context.close()
})

// The login screen.

const textEl = (page, text) => page.locator('body *').filter({ visible: true }).filter({ hasText: new RegExp(`^${text}$`) }).last()
const style = (locator, props) => locator.evaluate((el, props) => Object.fromEntries(props.map((p) => [p, getComputedStyle(el)[p]])), props)

test('login: "Welcome to" in regular weight and the wordmark in Catamaran black, 56 px in and 200 px down', async () => {
  for (const [width, welcomeSize, markSize] of [[390, '20px', '60px'], [1024, '24px', '96px'], [1366, '24px', '96px']]) {
    const { page, context } = await open(LOGIN_PAGE, width)
    const welcome = textEl(page, 'Welcome to')
    const mark = textEl(page, 'mysilio')
    const [wx, wy] = await box(welcome)
    assert.deepEqual([wx, wy], [56, 200], `"Welcome to" at ${width}`)
    assert.deepEqual(await style(welcome, ['fontSize', 'fontWeight']), { fontSize: welcomeSize, fontWeight: '400' }, `"Welcome to" at ${width}`)
    const m = await style(mark, ['fontSize', 'fontWeight', 'fontFamily'])
    assert.deepEqual([m.fontSize, m.fontWeight, m.fontFamily.split(',')[0].replace(/"/g, '')], [markSize, '900', 'Catamaran'], `the wordmark at ${width}`)
    assert.equal((await box(mark))[0], 56, `the wordmark's left edge at ${width}`)
    await context.close()
  }
})

test('login: a white field with a 1 px grey border and 6 px corners, and a small Next beside it on the same line at every width', async () => {
  for (const [width, field] of [[390, [56, 190, 42, '16px']], [1366, [56, 296, 38, '14px']]]) {
    const { page, context } = await open(LOGIN_PAGE, width)
    const input = page.locator('input').filter({ visible: true }).first()
    const next = page.getByRole('button', { name: /^Next/ }).filter({ visible: true })
    const [ix, iy, iw, ih] = await box(input)
    // Within a pixel, for the same reason as Next below.
    assert.ok([ix, iw, ih].every((v, i) => Math.abs(v - field[i]) <= 1), `the field at ${width}: ${[ix, iw, ih]} against ${field.slice(0, 3)}`)
    assert.deepEqual(await style(input, ['fontSize', 'borderTopWidth', 'borderTopColor', 'borderTopLeftRadius', 'backgroundColor']),
      { fontSize: field[3], borderTopWidth: '1px', borderTopColor: 'rgb(209, 213, 219)', borderTopLeftRadius: '6px', backgroundColor: 'rgb(255, 255, 255)' }, `the field at ${width}`)
    const [nx, ny, nw, nh] = await box(next)
    // Within a pixel: the two builds load Inter from different sources, and the text's width differs by that much.
    assert.ok(Math.abs(nw - 76) <= 1 && nh === 40, `Next's size at ${width}: ${nw} by ${nh}`)
    assert.ok(Math.abs(ny - iy) <= 2, `Next isn't on the field's line at ${width}: field y ${iy}, Next y ${ny}`)
    assert.ok(nx > ix + iw, `Next isn't to the right of the field at ${width}`)
    assert.deepEqual(await style(next, ['fontSize', 'fontWeight', 'color', 'backgroundColor', 'borderTopLeftRadius']),
      { fontSize: '12px', fontWeight: '400', color: 'rgb(14, 144, 163)', backgroundColor: 'rgb(255, 255, 255)', borderTopLeftRadius: '8px' }, `Next at ${width}`)
    await context.close()
  }
})

test('login: "By logging in you agree to our terms of service", 12 px, the link in yellow to /tos', { todo: 'this app has no terms page yet; the line waits on a decision' }, async () => {
  const { page, context } = await open(LOGIN_PAGE, 1366)
  const line = page.locator('div, p').filter({ visible: true }).filter({ hasText: /^By logging in you agree to our\s*terms of service$/ }).last()
  assert.equal(await line.isVisible(), true, 'no terms line')
  assert.equal((await style(line, ['fontSize'])).fontSize, '12px')
  const link = line.getByRole('link', { name: 'terms of service' })
  assert.equal(await link.getAttribute('href'), '/tos')
  assert.equal((await style(link, ['color'])).color, 'rgb(242, 184, 34)')
  await context.close()
})

test('login: from 1024 px the right half shows the forest painting, coloured by the gradient; below 1024 it is gone', async () => {
  const art = (page) => page.evaluate(() => {
    const el = [...document.querySelectorAll('body *')].find((e) => /forest-landscape\.png/.test(getComputedStyle(e).backgroundImage) && e.getBoundingClientRect().width > 0)
    if (!el) return null
    const b = el.getBoundingClientRect(), s = getComputedStyle(el)
    const tint = [...el.querySelectorAll('*')].map((c) => getComputedStyle(c)).find((c) => c.mixBlendMode === 'color')
    return { box: [b.x, b.y, b.width, b.height].map(Math.round), size: s.backgroundSize, position: s.backgroundPosition, tint: tint ? tint.backgroundImage.slice(0, 15) : null }
  })
  for (const width of [1024, 1366]) {
    const { page, context } = await open(LOGIN_PAGE, width)
    assert.deepEqual(await art(page), { box: [width / 2, 0, width / 2, 844], size: 'cover', position: '50% 50%', tint: 'linear-gradient' }, `the painting at ${width}`)
    await context.close()
  }
  const { page, context } = await open(LOGIN_PAGE, 1023)
  assert.equal(await art(page), null, 'the painting shows at 1023')
  await context.close()
})

test('login: the mushroom mark sits faint behind the text, at 5% opacity, pushed off the top left corner', async () => {
  for (const width of [390, 1366]) {
    const { page, context } = await open(LOGIN_PAGE, width)
    const mark = await page.evaluate(() => {
      const el = [...document.querySelectorAll('svg, img')].find((e) => e.getBoundingClientRect().width > 300)
      if (!el) return null
      const b = el.getBoundingClientRect()
      return { x: Math.round(b.x), y: Math.round(b.y), opacity: getComputedStyle(el).opacity }
    })
    assert.ok(mark, `no mark at ${width}`)
    assert.equal(mark.opacity, '0.05', `the mark's opacity at ${width}`)
    assert.ok(mark.x < -150 && mark.y < -60, `the mark at ${width} sits at ${mark.x}, ${mark.y}`)
    await context.close()
  }
})
