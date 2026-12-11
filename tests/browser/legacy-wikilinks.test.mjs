// Characterization tests for [[title]] links between notes in the old app (the `main` branch): how a link
// looks in the editor, where it goes, and the Links tab of the connections panel, which lists the notes a
// note links to and the notes that link to it. Measured in the old app signed in, with notes Moss and Lichen,
// and held against this app. Against the old app: the variables in legacy-rig.mjs. The old editor also sets
// up a list of note names after "[[", but none appeared on the rig, so it isn't tested here.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, toGardens } from './helpers.mjs'
import { LEGACY, openGardenPage, makeNote } from './legacy-rig.mjs'

const MY_GREEN = 'rgb(14, 144, 163)'

let server, browser, base
before(async () => {
  browser = await launch()
  if (LEGACY) base = LEGACY
  else { server = await serve(); base = server.url }
})
after(async () => { await browser?.close(); server?.close() })

async function openOrMake(page, name) {
  if (LEGACY && (await page.locator('h3', { hasText: new RegExp(`^${name}$`) }).count())) {
    await page.locator('h3', { hasText: new RegExp(`^${name}$`) }).click()
    await page.waitForTimeout(4000)
  } else await makeNote(page, name)
}

// Lichen's page, with a new line "See [[Moss]] and ash" typed at the end of its body.
async function lichenLinkingMoss() {
  const { page, context } = await openGardenPage(browser, base, 1366)
  if (!LEGACY) { await makeNote(page, 'Moss'); await toGardens(page) }
  await openOrMake(page, 'Lichen')
  const editor = page.locator('[contenteditable="true"]').last()
  await editor.click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('See [[Moss]] and ash')
  await page.waitForTimeout(LEGACY ? 3000 : 1000)
  return { page, context }
}

// The last [[Moss]] in the editor: its colour, its brackets' opacity, and any visible link inside it.
const mossLink = (page) => page.evaluate(() => {
  const box = (e) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round) }
  const all = [...document.querySelectorAll('[contenteditable] *')].filter((e) => e.textContent.startsWith('[[Moss]]') && e.textContent.length < 40)
  const el = all.filter((e) => !all.some((o) => o !== e && e.contains(o) && o.textContent === e.textContent)).pop()
  if (!el) return null
  const brackets = [...el.querySelectorAll('*')].filter((e) => e.children.length === 0 && /^(\[\[|\]\])$/.test(e.textContent))
  const lowest = (e) => { let o = 1; for (let x = e; x && x !== el.parentElement; x = x.parentElement) o *= Number(getComputedStyle(x).opacity); return o }
  const links = [...el.querySelectorAll('a')].filter((a) => a.getBoundingClientRect().width > 0)
  return { text: el.textContent, color: getComputedStyle(el).color, brackets: brackets.map(lowest), links: links.map((a) => [a.getAttribute('href'), box(a)]) }
})

const linksTab = (page) => page.evaluate(() => [...document.querySelectorAll('h4')].filter((h) => h.getBoundingClientRect().width > 0).map((h) => ({
  heading: h.textContent.trim(),
  size: getComputedStyle(h).fontSize,
  notes: [...(h.nextElementSibling?.querySelectorAll('a') || [])].map((a) => a.textContent.trim()),
})))

async function openConnections(page) {
  const col = await page.evaluate(() => {
    const c = [...document.querySelectorAll('div')].find((e) => { const s = getComputedStyle(e), b = e.getBoundingClientRect(); return s.position === 'absolute' && s.backgroundColor === 'rgb(243, 244, 246)' && Math.round(b.width) === 40 && e.querySelector('button') })
    return c && [...c.querySelectorAll(':scope > button')].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y] })
  })
  const last = col[col.length - 1]
  await page.mouse.click(last[0] + 20, last[1] + 20)
  await page.waitForTimeout(LEGACY ? 2500 : 800)
}

test('typing [[Moss]] makes a link in my-green, its brackets at half opacity until the pointer is over it', async () => {
  const { page, context } = await lichenLinkingMoss()
  const link = await mossLink(page)
  assert.ok(link, 'no [[Moss]] in the editor')
  assert.equal(link.color, MY_GREEN)
  assert.ok(link.brackets.length >= 1 && link.brackets.every((o) => o === 0.5), `the brackets' opacity ${link.brackets}`)
  assert.deepEqual(link.links, [], 'a link shows before the pointer is over it')
  await page.mouse.move(0, 0)
  const box = await page.evaluate(() => {
    const all = [...document.querySelectorAll('[contenteditable] *')].filter((e) => e.textContent.startsWith('[[Moss]]') && e.textContent.length < 40)
    const b = all[all.length - 1].getBoundingClientRect(); return [b.x + 8, b.y + b.height / 2]
  })
  await page.mouse.move(box[0], box[1])
  await page.waitForTimeout(600)
  const hovered = await mossLink(page)
  assert.ok(hovered.brackets.every((o) => o === 1), `the brackets' opacity on hover ${hovered.brackets}`)
  await context.close()
})

test("with the pointer over it, a 16 px icon after the link opens Moss's page", async () => {
  const { page, context } = await lichenLinkingMoss()
  const box = await page.evaluate(() => {
    const all = [...document.querySelectorAll('[contenteditable] *')].filter((e) => e.textContent.startsWith('[[Moss]]') && e.textContent.length < 40)
    const b = all[all.length - 1].getBoundingClientRect(); return [b.x + 8, b.y + b.height / 2]
  })
  await page.mouse.move(box[0], box[1])
  await page.waitForTimeout(600)
  const link = await mossLink(page)
  assert.equal(link.links.length, 1, 'no icon link on hover')
  assert.equal(link.links[0][1][2], 16, 'the icon is 16 px wide')
  await page.mouse.click(link.links[0][1][0] + 8, link.links[0][1][1] + 10)
  await page.waitForTimeout(LEGACY ? 5000 : 1000)
  assert.equal(await page.locator('.text-4xl', { hasText: /^Moss$/ }).count(), 1, "Moss's page didn't open")
  await context.close()
})

test('the Links tab lists "links from Lichen", holding Moss, and on Moss "links to Moss", holding Lichen; each opens its note', async () => {
  const { page, context } = await lichenLinkingMoss()
  await openConnections(page)
  const lichen = await linksTab(page)
  assert.deepEqual(lichen.map((s) => s.heading), ['links from Lichen', 'links to Lichen'])
  assert.ok(lichen.every((s) => s.size === '18px'))
  assert.ok(lichen[0].notes.includes('Moss'), `links from Lichen: ${lichen[0].notes}`)
  await page.locator('h4 + div a', { hasText: /^Moss$/ }).first().click()
  await page.waitForTimeout(LEGACY ? 5000 : 1000)
  assert.equal(await page.locator('.text-4xl', { hasText: /^Moss$/ }).count(), 1, "Moss's page didn't open")
  if (!(await page.locator('h4', { hasText: 'links to Moss' }).isVisible().catch(() => false))) await openConnections(page)
  const moss = await linksTab(page)
  assert.deepEqual(moss.map((s) => s.heading), ['links from Moss', 'links to Moss'])
  assert.ok(moss[1].notes.includes('Lichen'), `links to Moss: ${moss[1].notes}`)
  await context.close()
})

// The old app gives a title with no note an address, and opening it shows a note page with no title, no
// dates and no editor, and makes no note. Recorded as it is; whether it should make the note is a question.
test('opening a link to a title with no note shows an empty note page and makes no note', async () => {
  const { page, context } = await openGardenPage(browser, base, 1366)
  await openOrMake(page, 'Lichen')
  const editor = page.locator('[contenteditable="true"]').last()
  await editor.click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Also [[Bracken]] here')
  await page.waitForTimeout(LEGACY ? 3000 : 1000)
  const at = await page.evaluate(() => {
    const all = [...document.querySelectorAll('[contenteditable] *')].filter((e) => e.textContent.startsWith('[[Bracken]]') && e.textContent.length < 40)
    const b = all[all.length - 1].getBoundingClientRect(); return [b.x + 8, b.y + b.height / 2]
  })
  await page.mouse.move(at[0], at[1])
  await page.waitForTimeout(600)
  const icon = await page.evaluate(() => {
    const all = [...document.querySelectorAll('[contenteditable] *')].filter((e) => e.textContent.startsWith('[[Bracken]]') && e.textContent.length < 40)
    const a = [...all[all.length - 1].querySelectorAll('a')].find((x) => x.getBoundingClientRect().width > 0)
    const b = a.getBoundingClientRect(); return [b.x + 8, b.y + 10]
  })
  await page.mouse.click(icon[0], icon[1])
  await page.waitForTimeout(LEGACY ? 6000 : 1500)
  assert.equal(await page.locator('.text-4xl', { hasText: /\S/ }).count(), 0, 'the page has a title')
  assert.equal(await page.locator('[contenteditable="true"]').count(), 0, 'the page has an editor')
  if (LEGACY) { await page.getByText(process.env.GARDEN_PARITY_LEGACY_GARDEN, { exact: true }).first().click(); await page.waitForTimeout(4000) }
  else await toGardens(page)
  assert.equal(await page.locator('h3', { hasText: /^Bracken$/ }).count(), 0, 'a note named Bracken was made')
  await context.close()
})
