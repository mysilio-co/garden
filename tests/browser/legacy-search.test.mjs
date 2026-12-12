import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, toGardens } from './helpers.mjs'
import { LEGACY, openGardenPage, makeNote, rebuildLegacySearchIndex } from './legacy-rig.mjs'

/** The garden's own name, as the old app heads its results: the garden's title, or this app's one garden. */
const GARDEN_NAME = LEGACY ? process.env.GARDEN_PARITY_LEGACY_GARDEN : 'Your garden'

let server, browser, base
before(async () => {
  browser = await launch()
  if (LEGACY) { base = LEGACY; await rebuildLegacySearchIndex() }
  else { server = await serve(); base = server.url }
})
after(async () => { await browser?.close(); server?.close() })

async function searchFor(text) {
  const { page, context } = await openGardenPage(browser, base, 1366)
  if (!LEGACY) for (const n of ['Moss', 'Lichen', 'Fern']) { await makeNote(page, n); await toGardens(page) }
  const input = page.getByPlaceholder('Search').filter({ visible: true }).first()
  await input.click()
  await page.keyboard.type(text)
  await page.waitForTimeout(1500)
  const r = await page.evaluate(() => {
    const box = (e) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round) }
    const lb = document.querySelector('[role=listbox]')
    if (!lb) return null
    const leaves = [...lb.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().width > 0 && e.children.length === 0 && e.textContent.trim())
    const st = (e) => { const s = getComputedStyle(e); return [s.fontSize, s.color, s.textTransform] }
    return { panel: box(lb), rows: leaves.map((e) => ({ tag: e.tagName, role: e.getAttribute('role'), href: e.getAttribute('href'), text: e.textContent.trim(), box: box(e), style: st(e) })) }
  })
  return { page, context, input: await input.boundingBox(), r }
}

test('typing in search opens a 256 px panel under the box, right-aligned with it', async () => {
  const { context, input, r } = await searchFor('Lich')
  assert.ok(r, 'no results panel')
  assert.equal(r.panel[2], 256)
  assert.ok(Math.abs(r.panel[0] + r.panel[2] - (input.x + input.width)) <= 1, `the panel's right edge ${r.panel[0] + r.panel[2]} against the box's ${input.x + input.width}`)
  assert.ok(Math.abs(r.panel[1] - (input.y + input.height + 8)) <= 1, `the panel's top ${r.panel[1]}`)
  await context.close()
})

test("the results are headed by the garden's name in 12 px uppercase gray-300, each match a 32 px link", async () => {
  const { context, r } = await searchFor('Lich')
  const [heading, ...matches] = r.rows
  assert.deepEqual([heading.text, heading.style], [GARDEN_NAME, ['12px', 'rgb(209, 213, 219)', 'uppercase']], 'the heading')
  assert.equal(matches[0]?.text, 'Lichen', `the first match is ${matches[0]?.text}`)
  for (const match of matches) {
    assert.equal(match.tag, 'A', `${match.text} is a ${match.tag}, not a link`)
    assert.ok(match.href, `${match.text} has no address`)
    assert.deepEqual([match.box[3], match.style[0]], [32, '14px'], match.text)
  }
  await context.close()
})

test('Arrow down marks a match, and Enter opens the note it marks', async () => {
  const { page, context } = await searchFor('Lich')
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(300)
  const marked = await page.evaluate(() => {
    const activeId = document.activeElement?.getAttribute('aria-activedescendant')
    if (activeId && document.getElementById(activeId)) return document.getElementById(activeId).textContent.trim()
    const options = [...document.querySelectorAll('[role=listbox] [role=option], [role=listbox] a')]
    const active = options.find((o) => o.getAttribute('aria-selected') === 'true' || o.matches('[data-headlessui-state~="active"], .active, :focus'))
    return active ? active.textContent.trim() : null
  })
  assert.ok(marked, 'Arrow down marks no match')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(LEGACY ? 5000 : 1000)
  assert.equal(await page.locator('.text-4xl', { hasText: new RegExp(`^${marked}$`) }).count(), 1, `${marked}'s page didn't open`)
  await context.close()
})
