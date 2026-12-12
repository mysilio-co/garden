import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { deflateSync, crc32 } from 'node:zlib'
import { serve, launch, toGardens } from './helpers.mjs'
import { LEGACY, openGardenPage, makeNote } from './legacy-rig.mjs'

let server, browser, base
before(async () => {
  browser = await launch()
  if (LEGACY) base = LEGACY
  else { server = await serve(); base = server.url }
})
after(async () => { await browser?.close(); server?.close() })

/** An 800 by 400 PNG of one green, made here so the suite carries no binary file. */
function png(w, h, rgb) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type), data])) >>> 0)
    return Buffer.concat([len, Buffer.from(type), data, crc])
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 2, 0, 0, 0], 8)
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3).fill(Buffer.from(rgb))])
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(Array(h).fill(row)))), chunk('IEND', Buffer.alloc(0))])
}
const IMAGE = { name: 'cover.png', mimeType: 'image/png', buffer: png(800, 400, [40, 120, 80]) }

/** The note Fern's page, at `width`. */
async function openNote(width, name = 'Fern') {
  const { page, context } = await openGardenPage(browser, base, 1366)
  if (LEGACY && (await page.locator('h3', { hasText: new RegExp(`^${name}$`) }).count())) {
    await page.locator('h3', { hasText: new RegExp(`^${name}$`) }).click()
    await page.waitForTimeout(4000)
  } else await makeNote(page, name)
  await page.setViewportSize({ width, height: 844 })
  await page.waitForTimeout(700)
  return { page, context }
}

const box = 'const box = (e) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round) };'

/**
 * The gray-100 column's buttons, the header's bottom, the cover (the widest image below the header) and the
 * editor.
 */
const notePage = (page) => page.evaluate(`(() => { ${box}
  const bar = document.querySelector('.text-4xl')
  let hdr = bar; while (hdr && getComputedStyle(hdr).backgroundImage === 'none' && getComputedStyle(hdr).backgroundColor === 'rgba(0, 0, 0, 0)') hdr = hdr.parentElement
  const headerBottom = hdr ? Math.round(hdr.getBoundingClientRect().bottom) : null
  const col = [...document.querySelectorAll('div')].find((e) => {
    const s = getComputedStyle(e), b = e.getBoundingClientRect()
    return s.position === 'absolute' && s.backgroundColor === 'rgb(243, 244, 246)' && Math.round(b.width) === 40 && e.querySelector('button')
  })
  const cover = [...document.querySelectorAll('img')].filter((e) => e.getBoundingClientRect().top >= headerBottom - 1 && e.getBoundingClientRect().width > 200 && !e.closest('[role=dialog]'))[0]
  const editor = document.querySelector('[contenteditable="true"]')
  return { headerBottom, buttons: col ? [...col.querySelectorAll(':scope > button')].map(box) : [], cover: cover && box(cover), editor: editor && box(editor) }
})()`)

/** The open dialog: its white panel, its overlay, its visible buttons, the focused element, and any image in it. */
const dialog = (page) => page.evaluate(`(() => { ${box}
  const d = document.querySelector('[role=dialog]')
  if (!d) return null
  const panel = [...d.querySelectorAll('div')].find((e) => getComputedStyle(e).backgroundColor === 'rgb(255, 255, 255)' && e.getBoundingClientRect().width > 100)
  const overlay = [...d.querySelectorAll('div')].find((e) => getComputedStyle(e).position === 'fixed' && e !== d)
  return {
    panel: panel && box(panel), radius: panel && getComputedStyle(panel).borderRadius,
    overlay: overlay && [getComputedStyle(overlay).backgroundColor, getComputedStyle(overlay).backdropFilter],
    buttons: [...d.querySelectorAll('button')].filter((e) => e.getBoundingClientRect().width > 0).map((e) => [e.textContent.trim(), box(e)]),
    focused: document.activeElement && d.contains(document.activeElement) ? document.activeElement.textContent.trim() : null,
    cropper: !!d.querySelector('.cropper-container') && box(d.querySelector('.cropper-container')),
    preview: [...d.querySelectorAll('img')].filter((e) => !e.closest('.cropper-container')).map((e) => [...box(e), getComputedStyle(e).objectFit])[0] || null,
  }
})()`)

async function openDialog(page) {
  const { buttons } = await notePage(page)
  await page.mouse.click(buttons[0][0] + 20, buttons[0][1] + 20)
  await page.waitForTimeout(1200)
}
async function pickImage(page) {
  await page.locator('[role=dialog] input[type=file]').last().setInputFiles(IMAGE)
  await page.waitForTimeout(1500)
}
const names = (d) => d.buttons.map(([n]) => n)

test('the column holds two 40 px buttons: the cover image above the connections', async () => {
  const { page, context } = await openNote(1366)
  const { buttons } = await notePage(page)
  assert.equal(buttons.length, 2, `the column holds ${buttons.length} buttons`)
  for (const b of buttons) assert.deepEqual(b.slice(2), [40, 40])
  assert.equal(buttons[1][1] - buttons[0][1], 40, 'the cover image is the upper button')
  await context.close()
})

test('the cover button opens a dialog over a blurred black-20% overlay, with "pick a file" focused and "cancel"', async () => {
  const { page, context } = await openNote(1366)
  await openDialog(page)
  const d = await dialog(page)
  assert.ok(d, 'no dialog')
  assert.deepEqual(names(d), ['pick a file', 'cancel'])
  assert.equal(d.focused, 'pick a file')
  assert.deepEqual(d.overlay, ['rgba(0, 0, 0, 0.2)', 'blur(16px)'])
  assert.equal(d.radius, '8px')
  for (const [, b] of d.buttons) assert.equal(b[3], 40)
  await context.close()
})

test('the dialog is 384 px tall: 5/6 of the window wide and 32 px from the top from 640 px; centred and as wide as its buttons below', async () => {
  for (const [width, x, y, w] of [[1366, 114, 32, 1138], [890, 74, 32, 742], [390, 57, 190, 276]]) {
    const { page, context } = await openNote(width)
    await openDialog(page)
    const d = await dialog(page)
    const slack = width < 640 ? 2 : 0
    assert.ok(Math.abs(d.panel[2] - w) <= slack && Math.abs(d.panel[0] - x) <= slack / 2, `the panel at ${width}: ${d.panel} against ${[x, y, w, 384]}`)
    assert.deepEqual([d.panel[1], d.panel[3]], [y, 384], `the panel's top and height at ${width}`)
    await context.close()
  }
})

test('picking an image opens a 384 px cropper with "rotate", "done editing" and "cancel"', async () => {
  const { page, context } = await openNote(1366)
  await openDialog(page)
  await pickImage(page)
  const d = await dialog(page)
  assert.ok(d.cropper, 'no cropper')
  assert.equal(d.cropper[3], 384)
  assert.deepEqual(names(d), ['rotate', 'done editing', 'cancel'])
  await context.close()
})

test('"done editing" shows the crop as a 128 px tall preview, contained, with "pick a file", "edit", "save" and "cancel"', async () => {
  const { page, context } = await openNote(1366)
  await openDialog(page)
  await pickImage(page)
  await page.getByRole('dialog').getByRole('button', { name: 'done editing', exact: true }).click()
  await page.waitForTimeout(1000)
  const d = await dialog(page)
  assert.ok(!d.cropper, 'the cropper is still open')
  assert.ok(d.preview, 'no preview')
  assert.deepEqual([d.preview[2], d.preview[3], d.preview[4]], [256, 128, 'contain'], 'the preview of an 800 by 400 image')
  assert.deepEqual(names(d), ['pick a file', 'edit', 'save', 'cancel'])
  await page.getByRole('dialog').getByRole('button', { name: 'edit', exact: true }).click()
  await page.waitForTimeout(1000)
  assert.ok((await dialog(page)).cropper, '"edit" goes back to the cropper')
  await context.close()
})

test('"save" closes the dialog and shows the image under the header, the full width beside the nav, its height by its shape, above the editor', async () => {
  const { page, context } = await openNote(1366)
  await openDialog(page)
  await pickImage(page)
  await page.getByRole('dialog').getByRole('button', { name: 'done editing', exact: true }).click()
  await page.waitForTimeout(1000)
  await page.getByRole('dialog').getByRole('button', { name: 'save', exact: true }).click()
  await page.waitForTimeout(LEGACY ? 6000 : 1500)
  assert.equal(await dialog(page), null, 'the dialog is still open')
  const n = await notePage(page)
  assert.deepEqual(n.cover, [256, n.headerBottom, 1110, 555], 'the cover at 1366')
  assert.ok(n.editor[1] >= n.cover[1] + n.cover[3], `the editor's top ${n.editor[1]} is above the cover's foot`)
  assert.equal(n.buttons[0][1], n.headerBottom, 'the column stays at the top right, over the cover')
  await context.close()
})

test('the cover stays on the note: full width at every width, and on the card in its 160 px top, cropped to fit', async () => {
  const { page, context } = await openNote(1366)
  if (!LEGACY) {
    await openDialog(page); await pickImage(page)
    await page.getByRole('dialog').getByRole('button', { name: 'done editing', exact: true }).click(); await page.waitForTimeout(800)
    await page.getByRole('dialog').getByRole('button', { name: 'save', exact: true }).click(); await page.waitForTimeout(1500)
  }
  if (LEGACY) { await page.getByText(process.env.GARDEN_PARITY_LEGACY_GARDEN, { exact: true }).first().click(); await page.waitForTimeout(4000) }
  else await toGardens(page)
  const card = await page.evaluate(`(() => { ${box}
    const h = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === 'Fern')
    let c = h; while (c && getComputedStyle(c).boxShadow === 'none') c = c.parentElement
    const img = c && [...c.querySelectorAll('img')].find((e) => e.getBoundingClientRect().width > 200)
    let top = img; while (top && Math.round(top.getBoundingClientRect().height) !== 160) top = top.parentElement
    return { imgs: c && [...c.querySelectorAll('img')].map(box), card: c && box(c), img: img && [box(img), getComputedStyle(img).objectFit, img.naturalWidth, img.naturalHeight], top: top && box(top) }
  })()`)
  assert.ok(card.img, `Fern's card has no picture above its title: ${JSON.stringify(card)}`)
  assert.equal(card.img[1], 'cover')
  assert.deepEqual([card.img[2], card.img[3]], [800, 400], "the card shows the note's cover, not the splash")
  assert.ok(card.top && card.top[1] === card.card[1], 'the cover fills the top 160 px of the card')
  await page.locator('h3', { hasText: /^Fern$/ }).click()
  await page.waitForTimeout(LEGACY ? 5000 : 1000)
  for (const [width, x, w] of [[1366, 256, 1110], [890, 0, 890], [390, 0, 390]]) {
    await page.setViewportSize({ width, height: 844 })
    await page.waitForTimeout(700)
    const n = await notePage(page)
    assert.deepEqual(n.cover, [x, n.headerBottom, w, w / 2], `the cover at ${width}`)
  }
  await context.close()
})

test('Escape or a click outside closes the dialog', async () => {
  const { page, context } = await openNote(1366)
  await openDialog(page)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(900)
  assert.equal(await dialog(page), null, 'Escape left it open')
  await openDialog(page)
  await page.mouse.click(40, 600)
  await page.waitForTimeout(900)
  assert.equal(await dialog(page), null, 'a click outside left it open')
  await context.close()
})

const THE_REBUILD_CLOSES_ON_CANCEL = !LEGACY && "the rebuild's cancel closes the dialog; the old app's is a gap it fixes"
const THE_OLD_CANCEL_DOES_NOT_CLOSE = LEGACY && "the old app's cancel doesn't close the dialog, a gap the rebuild closes"
const WAITS_ON_THE_ACCESSIBILITY_PIECE = !LEGACY && 'waits on the accessibility piece'

test('"cancel" leaves the dialog open, at the first step and in the cropper', { skip: THE_REBUILD_CLOSES_ON_CANCEL }, async () => {
  const { page, context } = await openNote(1366)
  await openDialog(page)
  await page.getByRole('dialog').getByRole('button', { name: 'cancel', exact: true }).click()
  await page.waitForTimeout(2500)
  assert.deepEqual(names(await dialog(page)), ['pick a file', 'cancel'])
  await pickImage(page)
  await page.getByRole('dialog').getByRole('button', { name: 'cancel', exact: true }).click()
  await page.waitForTimeout(2500)
  const d = await dialog(page)
  assert.ok(d && d.cropper, 'the cropper closed')
  await context.close()
})

const THE_OLD_APP_LEFT_THE_COVER_BUTTON_UNNAMED = LEGACY && "the old app's cover button has no name, a gap the rebuild closes"

test('the cover button is named "Cover image" for a screen reader', { skip: THE_OLD_APP_LEFT_THE_COVER_BUTTON_UNNAMED }, async () => {
  const { page, context } = await openNote(1366)
  const { buttons } = await notePage(page)
  const named = await page.getByRole('button', { name: 'Cover image', exact: true }).boundingBox()
  assert.ok(named, 'no button named Cover image')
  assert.deepEqual([named.x, named.y].map(Math.round), buttons[0].slice(0, 2), 'the named button is not the column\'s first')
  await context.close()
})

test('"cancel" closes the dialog, at the first step and in the cropper', { skip: THE_OLD_CANCEL_DOES_NOT_CLOSE, todo: WAITS_ON_THE_ACCESSIBILITY_PIECE }, async () => {
  const { page, context } = await openNote(1366)
  await openDialog(page)
  await page.getByRole('dialog').getByRole('button', { name: 'cancel', exact: true }).click()
  await page.waitForTimeout(1200)
  assert.equal(await dialog(page), null, 'the first step stayed open')
  await openDialog(page)
  await pickImage(page)
  await page.getByRole('dialog').getByRole('button', { name: 'cancel', exact: true }).click()
  await page.waitForTimeout(1200)
  assert.equal(await dialog(page), null, 'the cropper stayed open')
  await context.close()
})
