// Leaflet content must come back from the editor as it went in. Bug: on the first run against
// leaflet.pub's own records, 53 of 60 documents came back different, because Garden dropped an
// empty `facets` or `children` list and `startIndex: 1`, which Leaflet's writers sometimes keep.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { contentToDoc, docToContent } from '@/lib/leaflet'

// Key order means nothing in a record (DAG-CBOR sorts keys), so compare with keys sorted.
const canon = (v: unknown) => JSON.stringify(v, (_k, x) =>
  x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x)

const block = (b: object) => ({ $type: 'pub.leaflet.pages.linearDocument#block', block: b })
const text = (plaintext: string, extra: object = {}) => ({ $type: 'pub.leaflet.blocks.text', plaintext, ...extra })
const item = (kind: string, plaintext: string, extra: object = {}) => ({ $type: `pub.leaflet.blocks.${kind}#listItem`, content: text(plaintext), ...extra })
const doc = (...blocks: object[]) => ({ $type: 'pub.leaflet.content', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: blocks.map(block) }] })
const roundTrip = (c: object) => docToContent(contentToDoc(c as never).doc, c as never)

test('an empty facets list stays, and a missing one stays missing', () => {
  const c = doc(text('With an empty list', { facets: [] }), text('With no list at all'),
    { $type: 'pub.leaflet.blocks.header', level: 2, facets: [], plaintext: 'A header' },
    // A list item's text takes its own path through the editor; the first version of this test missed it.
    { $type: 'pub.leaflet.blocks.unorderedList', children: [item('unorderedList', 'one', { content: text('one', { facets: [] }), children: [] })] })
  assert.equal(canon(roundTrip(c)), canon(c))
})

test('an empty children list on a list item stays', () => {
  const c = doc({ $type: 'pub.leaflet.blocks.unorderedList', children: [item('unorderedList', 'one', { children: [] }), item('unorderedList', 'two', { children: [] })] })
  assert.equal(canon(roundTrip(c)), canon(c))
})

test('startIndex: 1 on an ordered list stays', () => {
  const c = doc({ $type: 'pub.leaflet.blocks.orderedList', startIndex: 1, children: [item('orderedList', 'first'), item('orderedList', 'second')] })
  assert.equal(canon(roundTrip(c)), canon(c))
})
