// A publication's static site (the plan's phase 4): what Standard.site asks a site to carry, and the
// things a site must never do with a note's words or paths.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildSite, pagePath } from '@/lib/site'
import { contentToHtml } from '@/lib/html'

const DID = 'did:plc:sitesitesitesitesitesite'
const PUB = `at://${DID}/site.standard.publication/3pub0000000aa`
const doc = (rkey: string, title: string, text: string, extra: Record<string, unknown> = {}, facets: object[] = []) => ({
  uri: `at://${DID}/site.standard.document/${rkey}`,
  value: {
    $type: 'site.standard.document', site: PUB, path: `/${rkey}`, title, publishedAt: '2026-12-10T05:00:00.000Z',
    content: { $type: 'pub.leaflet.content', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [
      { $type: 'pub.leaflet.pages.linearDocument#block', block: { $type: 'pub.leaflet.blocks.text', plaintext: text, facets } },
    ] }] },
    ...extra,
  },
})
const pub = { uri: PUB, value: { $type: 'site.standard.publication', name: 'Mysilience', url: 'https://example.test/blog/' } }
const mention = (start: number, end: number, rkey: string) =>
  ({ index: { byteStart: start, byteEnd: end }, features: [{ $type: 'pub.leaflet.richtext.facet#atMention', atURI: `at://${DID}/site.standard.document/${rkey}` }] })

test('the site carries Standard.site verification: the publication at /.well-known, each note in its head', () => {
  const files = buildSite({ publication: pub, documents: [doc('3aaaaaaaaaaaa', 'Moss', 'Green.')] })
  assert.equal(files.get('.well-known/site.standard.publication'), PUB)
  assert.match(files.get('index.html')!, new RegExp(`<link rel="site.standard.publication" href="${PUB}">`))
  const page = files.get('3aaaaaaaaaaaa/index.html')!
  assert.match(page, new RegExp(`<link rel="site.standard.document" href="at://${DID}/site.standard.document/3aaaaaaaaaaaa">`))
  assert.match(page, /<link rel="canonical" href="https:\/\/example\.test\/blog\/3aaaaaaaaaaaa">/)
})

test('only notes in this publication are on its site, and a link to another of them is a relative link', () => {
  const other = doc('3ccccccccccccc'.slice(0, 13), 'Elsewhere', 'Not here.', { site: `at://${DID}/site.standard.publication/3other00000aa` })
  const files = buildSite({ publication: pub, documents: [
    doc('3aaaaaaaaaaaa', 'Moss', 'See Fern and Elsewhere.', {}, [mention(4, 8, '3bbbbbbbbbbbb'), mention(13, 22, other.uri.split('/').pop()!)]),
    doc('3bbbbbbbbbbbb', 'Fern', 'Fronds.'),
    other,
  ] })
  assert.deepEqual([...files.keys()].sort(), ['.well-known/site.standard.publication', '3aaaaaaaaaaaa/index.html', '3bbbbbbbbbbbb/index.html', 'index.html'])
  const moss = files.get('3aaaaaaaaaaaa/index.html')!
  assert.match(moss, /See <a href="\.\.\/3bbbbbbbbbbbb\/">Fern<\/a> and Elsewhere\./)
  assert.doesNotMatch(files.get('index.html')!, /Elsewhere/)
})

test("a note's path can't climb out of the site", () => {
  assert.equal(pagePath({ uri: `at://${DID}/site.standard.document/3aaaaaaaaaaaa`, value: { path: '/../../etc' } }), '3aaaaaaaaaaaa')
  assert.equal(pagePath({ uri: `at://${DID}/site.standard.document/3aaaaaaaaaaaa`, value: { path: '/notes/moss/' } }), 'notes/moss')
})

test("a note's words and title are text, never markup, and only web links become links", () => {
  const files = buildSite({ publication: pub, documents: [doc('3aaaaaaaaaaaa', '<script>alert(1)</script>', 'a <b> & "c"')] })
  const page = files.get('3aaaaaaaaaaaa/index.html')!
  assert.doesNotMatch(page, /<script>/)
  assert.match(page, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.match(page, /a &lt;b&gt; &amp; &quot;c&quot;/)
  const html = contentToHtml({ $type: 'pub.leaflet.content', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [
    { $type: 'pub.leaflet.pages.linearDocument#block', block: { $type: 'pub.leaflet.blocks.text', plaintext: 'bad good', facets: [
      { index: { byteStart: 0, byteEnd: 3 }, features: [{ $type: 'pub.leaflet.richtext.facet#link', uri: 'javascript:alert(1)' }] },
      { index: { byteStart: 4, byteEnd: 8 }, features: [{ $type: 'pub.leaflet.richtext.facet#link', uri: 'https://example.test' }] }] } },
  ] }] } as never, () => null)
  assert.equal(html, '<p>bad <a href="https://example.test" rel="nofollow noopener">good</a></p>')
})

test("the site loads no script and nothing from another address", () => {
  const files = buildSite({ publication: pub, documents: [doc('3aaaaaaaaaaaa', 'Moss', 'Green.')] })
  for (const [path, text] of files) {
    if (!path.endsWith('.html')) continue
    assert.doesNotMatch(text, /<script|<iframe|<img|@import|url\(|src=/i, path)
  }
})

// From Leaflet's 28 block lexicons (2026-12-10): a members-only delimiter marks where members-only
// content begins, and an html block is page HTML Leaflet draws only in a sandboxed frame.
test('a public site stops at the members-only delimiter and leaves out page HTML', () => {
  const b = (block: object) => ({ $type: 'pub.leaflet.pages.linearDocument#block', block })
  const html = contentToHtml({ $type: 'pub.leaflet.content', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [
    b({ $type: 'pub.leaflet.blocks.text', plaintext: 'For everyone.' }),
    b({ $type: 'pub.leaflet.blocks.html', html: '<script>alert(1)</script><p>Framed</p>' }),
    b({ $type: 'pub.leaflet.blocks.iframe', url: 'https://example.test', html: '<b>old</b>' }),
    b({ $type: 'pub.leaflet.blocks.membersOnlyDelimiter' }),
    b({ $type: 'pub.leaflet.blocks.text', plaintext: 'For members only.' }),
  ] }] } as never, () => null)
  assert.equal(html, '<p>For everyone.</p>')
})
