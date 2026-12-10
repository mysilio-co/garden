// A publication's site as a reader sees it in a browser. Found in a play test of eb9b384: the tag links on a
// post page were 2.91:1 against the page (teal inside a line faded to 70%), below the 4.5:1 that small text needs.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { launch, serve, writeSite } from './helpers.mjs'
import { buildSite } from '@/lib/site'

const DID = 'did:plc:sitesitesitesitesitesite'
const PUB = `at://${DID}/site.standard.publication/3pub0000000aa`
const pub = { uri: PUB, value: { $type: 'site.standard.publication', name: 'Field notes', url: 'https://example.test', description: 'Notes from walks.' } }
const doc = (rkey, title, publishedAt, tags) => ({
  uri: `at://${DID}/site.standard.document/${rkey}`,
  value: { $type: 'site.standard.document', site: PUB, path: `/${rkey}`, title, publishedAt, tags, description: 'Green.',
    content: { $type: 'pub.leaflet.content', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [
      { $type: 'pub.leaflet.pages.linearDocument#block', block: { $type: 'pub.leaflet.blocks.text', plaintext: 'Moss grows on the north side.' } }] }] } },
})

let browser, site
before(async () => {
  browser = await launch()
  site = await serve(writeSite(buildSite({ publication: pub, documents: [
    doc('3aaaaaaaaaaaa', 'Moss', '2026-12-01T10:00:00.000Z', ['field', 'green']),
    doc('3bbbbbbbbbbbb', 'Fern', '2026-12-05T10:00:00.000Z', ['green']),
  ] })))
})
after(async () => { await browser?.close(); site?.close() })

// The contrast of each visible text against the page's background, with every ancestor's opacity applied.
const contrasts = (page) => page.evaluate(() => {
  const rgb = (c) => c.match(/[\d.]+/g).map(Number)
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
  const L = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  const bg = rgb(getComputedStyle(document.body).backgroundColor)
  const out = []
  for (const el of document.body.querySelectorAll('*')) {
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
    if (!own || !el.getClientRects().length) continue
    let a = 1; for (let e = el; e; e = e.parentElement) a *= Number(getComputedStyle(e).opacity)
    const [r, g, b, ca = 1] = rgb(getComputedStyle(el).color); const k = a * ca
    const fg = [k * r + (1 - k) * bg[0], k * g + (1 - k) * bg[1], k * b + (1 - k) * bg[2]]
    const [x, y] = [L(fg), L(bg)]
    out.push({ text: el.textContent.trim().slice(0, 30), ratio: (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) })
  }
  return out
})

test('every text and link on the site is at least 4.5:1 against the page', async () => {
  const page = await browser.newPage()
  for (const p of ['/', '/3aaaaaaaaaaaa/', '/tags/green/']) {
    await page.goto(site.url + p)
    for (const c of await contrasts(page)) assert.ok(c.ratio >= 4.5, `"${c.text}" on ${p} is ${c.ratio.toFixed(2)}:1`)
  }
  await page.close()
})
