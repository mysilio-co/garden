import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch } from './helpers.mjs'
import { LEGACY, openGardenPage, makeNote } from './legacy-rig.mjs'

const WAITS_ON_THE_FORMATTING_PIECE = !LEGACY && 'waits on the formatting piece'
const GRAY_100 = 'rgb(243, 244, 246)'
const YELLOW_200 = 'rgb(254, 240, 138)'

let server, browser, base, context, page, blocks, pageCrashed = false
before(async () => {
  browser = await launch()
  if (LEGACY) base = LEGACY
  else { server = await serve(); base = server.url }
  ;({ page, context } = await openGardenPage(browser, base, 1366))
  if (LEGACY && (await page.locator('h3', { hasText: /^Moss$/ }).count())) {
    await page.locator('h3', { hasText: /^Moss$/ }).click()
    await page.waitForTimeout(4000)
  } else await makeNote(page, 'Moss')
  page.on('pageerror', () => { pageCrashed = true })
  await page.locator('[contenteditable="true"]').last().click()
  await page.keyboard.press('Control+End')
  const k = page.keyboard
  const typeLineThenPress = async (s, end = 'Enter') => { await k.type(s, { delay: 15 }); if (end) await k.press(end); await page.waitForTimeout(250) }
  await k.press('Enter')
  await typeLineThenPress('# Heading one'); await typeLineThenPress('after heading')
  await typeLineThenPress('## Heading two'); await typeLineThenPress('### Heading three'); await typeLineThenPress('#### Heading four')
  await typeLineThenPress('> A quote'); await typeLineThenPress('after quote')
  await typeLineThenPress('```', null); await page.waitForTimeout(200); await typeLineThenPress('code one'); await typeLineThenPress('code two', 'Control+Enter'); await typeLineThenPress('after code')
  await typeLineThenPress('Marks **bold** and *ital* and _also_ and __under__ and ==hi== and ~~struck~~ end')
  await typeLineThenPress('Typed "smart" \'single\' -> arrow -- dash ... dots end')
  await k.type('Soft'); await k.press('Shift+Enter'); await typeLineThenPress('break')
  await typeLineThenPress('[] todo item')
  await typeLineThenPress('- dash item'); await typeLineThenPress('second item'); await k.press('Enter'); await page.waitForTimeout(250)
  await typeLineThenPress('1. numbered'); await typeLineThenPress('second number'); await k.press('Enter'); await page.waitForTimeout(250)
  await typeLineThenPress('* star item', null)
  await page.waitForTimeout(LEGACY ? 3000 : 800)
  blocks = await page.evaluate(() => {
    const root = [...document.querySelectorAll('[contenteditable="true"]')].pop()
    const st = (e) => { const s = getComputedStyle(e); return { size: s.fontSize, weight: s.fontWeight, bg: s.backgroundColor, border: `${s.borderLeftWidth} ${s.borderLeftStyle} ${s.borderLeftColor}`, color: s.color, mono: /mono/i.test(s.fontFamily), padLeft: s.paddingLeft } }
    const effectiveMarksOfEachLeaf = (block) => [...block.querySelectorAll('*')].filter((x) => x.children.length === 0 && x.textContent.trim()).map((x) => {
      let weight = 400, italic = false, underline = false, strike = false, bg = null
      for (let a = x; a && a !== block.parentElement; a = a.parentElement) {
        const s = getComputedStyle(a)
        weight = Math.max(weight, Number(s.fontWeight)); italic ||= s.fontStyle === 'italic'
        underline ||= s.textDecorationLine.includes('underline'); strike ||= s.textDecorationLine.includes('line-through')
        if (!bg && s.backgroundColor !== 'rgba(0, 0, 0, 0)') bg = s.backgroundColor
      }
      return { text: x.textContent, weight, italic, underline, strike, bg }
    })
    return [...root.children].map((e) => ({
      tag: e.tagName, text: e.innerText, lines: e.innerText.split('\n').filter(Boolean).length, style: st(e), marks: effectiveMarksOfEachLeaf(e),
      items: e.matches('ul,ol') ? [...e.children].map((li) => [li.innerText, getComputedStyle(li).listStyleType]) : null,
      checkbox: !!e.querySelector('input[type=checkbox]'),
    }))
  })
})
after(async () => { await context?.close(); await browser?.close(); server?.close() })

const lastBlockStartingWith = (start) => { const i = blocks.findLastIndex((b) => b.text.startsWith(start)); return [blocks[i], blocks[i + 1]] }

test('"# ", "## " and "### " make headings of 30, 24 and 20 px at normal weight; "#### " a plain 18 px line', { todo: WAITS_ON_THE_FORMATTING_PIECE }, () => {
  for (const [start, tag, size] of [['Heading one', 'H1', '30px'], ['Heading two', 'H2', '24px'], ['Heading three', 'H3', '20px']]) {
    const [b] = lastBlockStartingWith(start)
    assert.ok(b, `no ${start}`)
    assert.deepEqual([b.tag, b.text, b.style.size, b.style.weight], [tag, start, size, '400'], start)
  }
  const [four] = lastBlockStartingWith('Heading four')
  assert.deepEqual([four.text, four.style.size, four.style.weight], ['Heading four', '18px', '400'], '#### leaves a plain line without the hashes')
})

test('Enter at the end of a heading starts a plain paragraph', () => {
  const [, next] = lastBlockStartingWith('Heading one')
  assert.deepEqual([next.tag, next.text, next.style.size], ['P', 'after heading', '18px'])
})

test('"> " makes a quote on gray-100 with a 2 px gray-400 left border in gray-600; Enter at its end leaves it', { todo: WAITS_ON_THE_FORMATTING_PIECE }, () => {
  const [q, next] = lastBlockStartingWith('A quote')
  assert.equal(q.tag, 'BLOCKQUOTE')
  assert.deepEqual([q.style.bg, q.style.border, q.style.color], [GRAY_100, '2px solid rgb(156, 163, 175)', 'rgb(75, 85, 99)'])
  assert.deepEqual([next.tag, next.text], ['P', 'after quote'])
})

test('``` makes a code block in a mono font on gray-100; Enter adds a line in it and Ctrl+Enter leaves it', { todo: WAITS_ON_THE_FORMATTING_PIECE }, () => {
  const [c, next] = lastBlockStartingWith('code one')
  assert.equal(c.tag, 'PRE')
  assert.deepEqual([c.style.bg, c.style.mono], [GRAY_100, true])
  assert.equal(c.lines, 2, `the code block holds ${c.lines} lines`)
  assert.deepEqual([next.tag, next.text], ['P', 'after code'])
})

test('**bold**, *italic*, _italic_, __underline__ and ==highlight== mark the words and drop the signs; ~~ drops its tildes and marks nothing', { todo: WAITS_ON_THE_FORMATTING_PIECE }, () => {
  const [p] = lastBlockStartingWith('Marks ')
  assert.equal(p.text, 'Marks bold and ital and also and under and hi and struck end')
  const markOn = (t) => p.marks.find((x) => x.text === t)
  assert.equal(markOn('bold').weight, 700)
  assert.ok(markOn('ital').italic && markOn('also').italic, 'italic')
  assert.ok(markOn('under').underline, 'underline')
  assert.equal(markOn('hi').bg, YELLOW_200)
  const s = markOn('struck')
  assert.deepEqual([s.weight, s.italic, s.underline, s.strike, s.bg], [400, false, false, false, null], '~~ marks nothing')
})

test('typing turns straight quotes curly, -> into an arrow, -- into an em dash and ... into an ellipsis', { todo: WAITS_ON_THE_FORMATTING_PIECE }, () => {
  const [p] = lastBlockStartingWith('Typed ')
  assert.equal(p.text, 'Typed “smart” ‘single’ → arrow — dash … dots end')
})

test('Shift+Enter breaks the line inside the paragraph', { todo: WAITS_ON_THE_FORMATTING_PIECE }, () => {
  const [p] = lastBlockStartingWith('Soft')
  assert.deepEqual([p.tag, p.lines, p.text.replace('\n', '/')], ['P', 2, 'Soft/break'])
})

test('"[] " leaves a plain line, with no checkbox', { todo: WAITS_ON_THE_FORMATTING_PIECE }, () => {
  const [b] = lastBlockStartingWith('todo item')
  assert.deepEqual([b.text, b.checkbox, b.style.size], ['todo item', false, '18px'])
})

test('"- ", "* " and "1. " start lists 20 px in; Enter adds an item, and Enter on an empty item ends the list', { todo: WAITS_ON_THE_FORMATTING_PIECE }, () => {
  const [dash] = lastBlockStartingWith('dash item')
  assert.deepEqual([dash.tag, dash.style.padLeft, dash.items], ['UL', '20px', [['dash item', 'disc'], ['second item', 'disc']]])
  const [num] = lastBlockStartingWith('numbered')
  assert.deepEqual([num.tag, num.style.padLeft, num.items], ['OL', '20px', [['numbered', 'decimal'], ['second number', 'decimal']]])
  const [star] = lastBlockStartingWith('star item')
  assert.deepEqual([star.tag, star.items], ['UL', [['star item', 'disc']]])
})

test('nothing typed above crashes the page', () => {
  assert.equal(pageCrashed, false)
})

test('`code` between backticks makes inline code in a mono font on gray-200', { todo: 'the old app crashes on this input ("Cannot resolve a DOM point from Slate point"); waits on a decision' }, async () => {
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Inline `code` end', { delay: 15 })
  await page.waitForTimeout(800)
  const code = await page.evaluate(() => {
    const leaf = [...document.querySelectorAll('[contenteditable="true"] *')].find((x) => x.children.length === 0 && x.textContent === 'code')
    if (!leaf) return null
    let a = leaf, bg = null, mono = false
    for (; a && !a.matches('[contenteditable]'); a = a.parentElement) { const s = getComputedStyle(a); if (!bg && s.backgroundColor !== 'rgba(0, 0, 0, 0)') bg = s.backgroundColor; mono ||= /mono/i.test(s.fontFamily) }
    return { bg, mono }
  })
  assert.deepEqual(code, { bg: 'rgb(229, 231, 235)', mono: true })
})
