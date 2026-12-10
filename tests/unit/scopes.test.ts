// Signing in asks for who the person is and for their private garden: spaces of the garden type that they own,
// holding only the garden's four collections (the default garden is made at first sign-in, 2026-12-10). Publish
// asks for the same plus the two public collections it writes. Nothing else.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PUBLISH_SCOPE, SIGN_IN_SCOPE } from '@/lib/scopes'

const GARDEN = 'space:garden.mysilio.space.garden?collection=site.standard.document&collection=pub.leaflet.comment&collection=at.margin.note&collection=community.lexicon.bookmarks.bookmark&manage=create&manage=update'

test('signing in asks for who you are and your own garden, and nothing more', () => {
  assert.deepEqual(SIGN_IN_SCOPE.split(' ').sort(), ['atproto', GARDEN])
})

test('Publish asks for the same plus the two collections it writes, and nothing else', () => {
  assert.deepEqual(PUBLISH_SCOPE.split(' ').sort(), ['atproto', 'repo:site.standard.document', 'repo:site.standard.publication', GARDEN].sort())
})
