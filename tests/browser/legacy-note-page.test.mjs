// Characterization tests for a note's page in the old app (the `main` branch): where the note sits, the
// gray-100 column at its top right, and the connections panel it opens. Measured in the old app signed in,
// on a note, and held against this app's note page. Against the old app: the variables in legacy-rig.mjs.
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
  if (LEGACY) {
    if (!(await page.locator('h3', { hasText: /^Moss$/ }).count())) await makeNote(page, 'Moss')
    else { await page.locator('h3', { hasText: /^Moss$/ }).click(); await page.waitForTimeout(4000) }
  } else await makeNote(page, 'Moss')
  await page.setViewportSize({ width, height: 844 })
  await page.waitForTimeout(700)
  return { page, context }
}

// The header's bottom edge, the gray-100 column (absolutely placed, 40 px wide) and its buttons.
const layout = (page) => page.evaluate(() => {
  const box = (e) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round) }
  const bar = document.querySelector('.text-4xl')
  let hdr = bar; while (hdr && getComputedStyle(hdr).backgroundImage === 'none' && getComputedStyle(hdr).backgroundColor === 'rgba(0, 0, 0, 0)') hdr = hdr.parentElement
  const col = [...document.querySelectorAll('div')].find((e) => {
    const s = getComputedStyle(e), b = e.getBoundingClientRect()
    return s.position === 'absolute' && s.backgroundColor === 'rgb(243, 244, 246)' && Math.round(b.width) === 40 && e.querySelector('button')
  })
  const heading = [...document.querySelectorAll('h2,h3')].find((e) => e.textContent.trim() === 'Connections' && e.getBoundingClientRect().width > 0)
  let panel = heading; while (panel && panel.getBoundingClientRect().height < 200) panel = panel.parentElement
  return {
    headerBottom: hdr ? Math.round(hdr.getBoundingClientRect().bottom) : null,
    column: col && { box: box(col), radius: getComputedStyle(col).borderBottomLeftRadius, buttons: [...col.querySelectorAll('button')].map(box) },
    panel: panel && { box: box(panel), headRow: box(heading.parentElement), headBg: getComputedStyle(heading.parentElement).backgroundColor },
  }
})
const openConnections = async (page) => {
  const { column } = await layout(page)
  const last = column.buttons[column.buttons.length - 1]
  await page.mouse.click(last[0] + 20, last[1] + 20)
  await page.waitForTimeout(1500)
}

test("a note's page has the gray-100 column at the page's top right edge, right under the header, with 8 px rounding at its foot", async () => {
  for (const width of [390, 890, 1366]) {
    const { page, context } = await openNote(width)
    const { headerBottom, column } = await layout(page)
    assert.ok(column, `no column at ${width}`)
    assert.equal(column.box[0] + column.box[2], width, `the column's right edge at ${width}`)
    assert.equal(column.box[1], headerBottom, `the column's top at ${width}, under the header's bottom ${headerBottom}`)
    assert.equal(column.radius, '8px')
    await context.close()
  }
})

test('the column holds two 40 px buttons: the cover image above the connections', { todo: 'the cover image is its own piece' }, async () => {
  const { page, context } = await openNote(1366)
  const { column } = await layout(page)
  assert.equal(column.buttons.length, 2, `the column holds ${column.buttons.length} buttons`)
  for (const b of column.buttons) assert.deepEqual(b.slice(2), [40, 40])
  await context.close()
})

test('the connections open at the right edge beside the note, from the header down, and the column steps aside', async () => {
  for (const width of [890, 1366]) {
    const { page, context } = await openNote(width)
    await openConnections(page)
    const { headerBottom, column, panel } = await layout(page)
    assert.ok(panel, `no panel at ${width}`)
    assert.equal(panel.box[0] + panel.box[2], width, `the panel's right edge at ${width}`)
    assert.equal(panel.box[1], headerBottom, `the panel's top at ${width}`)
    assert.ok(panel.box[2] < 400, `the panel is ${panel.box[2]} px wide at ${width}`)
    assert.deepEqual([panel.headRow[3], panel.headBg], [60, 'rgb(243, 244, 246)'], `the panel's heading row at ${width}`)
    // The old column slides off past the right edge while the panel is open.
    assert.ok(!column || column.box[0] >= width, `the column stays in view while the panel is open at ${width}`)
    await context.close()
  }
})

test('on a phone the connections open full width, above the note, from the header down', async () => {
  const { page, context } = await openNote(390)
  await openConnections(page)
  const { headerBottom, panel } = await layout(page)
  assert.ok(panel, 'no panel at 390')
  assert.deepEqual([panel.box[0], panel.box[1], panel.box[2]], [0, headerBottom, 390])
  await context.close()
})

test("closing the connections brings the column back", async () => {
  const { page, context } = await openNote(1366)
  await openConnections(page)
  await page.getByRole('button', { name: 'Close connections panel' }).click()
  await page.waitForTimeout(1500)
  const { column, panel } = await layout(page)
  assert.equal(panel, undefined, 'the panel stayed')
  assert.ok(column, 'the column did not come back')
  await context.close()
})

test('from 640 to 767 px with the connections open, the editor keeps its toolbar width and the panel starts beside it', async () => {
  for (const width of [640, 700, 767]) {
    const { page, context } = await openNote(width)
    await openConnections(page)
    const { panel } = await layout(page)
    const editor = await page.locator('[contenteditable="true"]').last().boundingBox()
    assert.ok(panel, `no panel at ${width}`)
    assert.deepEqual([Math.round(editor.x), Math.round(editor.width), panel.box[0]], [40, 364, 444], `the editor's x and width and the panel's left edge at ${width}`)
    await context.close()
  }
})
