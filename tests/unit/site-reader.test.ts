// What a reader of a publication's site needs in the first build: a plain page that loads with no scripts,
// an index and tag pages, a post header with its dates, previous and next links, and (once decided) the
// published posts that link to this one. Each test fails until the generator does it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildSite } from '@/lib/site'

const DID = 'did:plc:readerreaderreaderreader'
const PUB = `at://${DID}/site.standard.publication/3pub0000000aa`
const pub = { uri: PUB, value: { $type: 'site.standard.publication', name: 'Mysilience', url: 'https://example.test/blog' } }
const mention = (start: number, end: number, rkey: string) =>
  ({ index: { byteStart: start, byteEnd: end }, features: [{ $type: 'pub.leaflet.richtext.facet#atMention', atURI: `at://${DID}/site.standard.document/${rkey}` }] })
const doc = (rkey: string, title: string, publishedAt: string, extra: Record<string, unknown> = {}, text = 'Words.', facets: object[] = []) => ({
  uri: `at://${DID}/site.standard.document/${rkey}`,
  value: {
    $type: 'site.standard.document', site: PUB, path: `/${rkey}`, title, publishedAt,
    content: { $type: 'pub.leaflet.content', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [
      { $type: 'pub.leaflet.pages.linearDocument#block', block: { $type: 'pub.leaflet.blocks.text', plaintext: text, facets } },
    ] }] },
    ...extra,
  },
})
// Three posts, oldest first: Moss, then Fern, then Lichen.
const three = () => [
  doc('3aaaaaaaaaaaa', 'Moss', '2026-12-01T10:00:00.000Z', { description: 'On the north side.', tags: ['field', 'green'], updatedAt: '2026-12-09T10:00:00.000Z' }),
  doc('3bbbbbbbbbbbb', 'Fern', '2026-12-05T10:00:00.000Z', { description: 'Fronds unrolling.', tags: ['green'] }),
  doc('3cccccccccccc', 'Lichen', '2026-12-08T10:00:00.000Z', { description: 'A partnership.', tags: ['field'] }),
]
const pageOf = (files: Map<string, string>, rkey: string) => files.get(`${rkey}/index.html`)!

test('every page is plain: no scripts, and nothing loaded from another origin', () => {
  const files = buildSite({ publication: pub, documents: three() })
  for (const [p, html] of files) {
    if (!p.endsWith('.html')) continue
    assert.doesNotMatch(html, /<script/i, `${p} has a script`)
    assert.doesNotMatch(html, /<(img|iframe|video|audio|source)[^>]+src="(https?:)?\/\//i, `${p} loads media from another origin`)
    assert.doesNotMatch(html, /<link[^>]+rel="(stylesheet|preload|icon)"[^>]+href="(https?:)?\/\//i, `${p} loads a file from another origin`)
  }
})

test('the index lists posts newest first, each with its title, published date and description', () => {
  const index = buildSite({ publication: pub, documents: three() }).get('index.html')!
  const at = (s: string) => index.indexOf(s)
  assert.ok(at('Lichen') > 0 && at('Lichen') < at('Fern') && at('Fern') < at('Moss'), 'newest first')
  for (const s of ['A partnership.', 'Fronds unrolling.', 'On the north side.', 'Dec 8, 2026', 'Dec 5, 2026', 'Dec 1, 2026']) assert.ok(at(s) > 0, `index is missing "${s}"`)
})

test('each tag has a page at tags/<tag>/ listing its posts, and a post links to its tags', () => {
  const files = buildSite({ publication: pub, documents: three() })
  const field = files.get('tags/field/index.html')
  assert.ok(field, 'no tags/field/index.html')
  assert.match(field!, /Lichen/)
  assert.match(field!, /Moss/)
  assert.doesNotMatch(field!, /Fern/)
  assert.match(pageOf(files, '3aaaaaaaaaaaa'), /href="\.\.\/tags\/green\/"/)
})

test("a post's header shows its title, the publication's name, its published date and its last-tended date", () => {
  const moss = pageOf(buildSite({ publication: pub, documents: three() }), '3aaaaaaaaaaaa')
  assert.match(moss, /<h1>Moss<\/h1>/)
  assert.match(moss, /Mysilience/)
  assert.match(moss, /Published <time datetime="2026-12-01T10:00:00.000Z">Dec 1, 2026<\/time>/)
  assert.match(moss, /Last tended <time datetime="2026-12-09T10:00:00.000Z">Dec 9, 2026<\/time>/)
})

test('a post links to the previous and next posts by date; the first and last have only one', () => {
  const files = buildSite({ publication: pub, documents: three() })
  const fern = pageOf(files, '3bbbbbbbbbbbb')
  assert.match(fern, /Previous[^<]*<a href="\.\.\/3aaaaaaaaaaaa\/">Moss<\/a>/)
  assert.match(fern, /Next[^<]*<a href="\.\.\/3cccccccccccc\/">Lichen<\/a>/)
  assert.doesNotMatch(pageOf(files, '3aaaaaaaaaaaa'), /Previous/)
  assert.doesNotMatch(pageOf(files, '3cccccccccccc'), /Next/)
})

// Waits on a product decision: should each post on a public site list the published posts that link to it?
test('a post lists, under "Linked from", the published posts that link to it', { skip: 'waits on a product decision' }, () => {
  const docs = three()
  docs[2] = doc('3cccccccccccc', 'Lichen', '2026-12-08T10:00:00.000Z', {}, 'Like Moss.', [mention(5, 9, '3aaaaaaaaaaaa')])
  const moss = pageOf(buildSite({ publication: pub, documents: docs }), '3aaaaaaaaaaaa')
  assert.match(moss, /Linked from[\s\S]*<a href="\.\.\/3cccccccccccc\/">Lichen<\/a>/)
  assert.doesNotMatch(pageOf(buildSite({ publication: pub, documents: docs }), '3bbbbbbbbbbbb'), /Linked from/)
})
