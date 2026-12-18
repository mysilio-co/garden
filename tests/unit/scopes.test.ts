import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PUBLISH_SCOPE, SIGN_IN_SCOPE } from '@/lib/scopes'

const GARDEN = 'space:garden.mysilio.space.garden?collection=site.standard.document&collection=pub.leaflet.comment&collection=at.margin.note&collection=community.lexicon.bookmarks.bookmark&collection=place.stream.chat.message&collection=garden.mysilio.garden&manage=create&manage=update'

test('signing in asks for who you are, your own garden, and uploading images for covers, and nothing more', () => {
  assert.deepEqual(SIGN_IN_SCOPE.split(' ').sort(), ['atproto', 'blob:image/*', GARDEN].sort())
})

test('Publish asks for the same plus the two collections it writes, and nothing else', () => {
  assert.deepEqual(PUBLISH_SCOPE.split(' ').sort(), ['atproto', 'blob:image/*', 'repo:site.standard.document', 'repo:site.standard.publication', GARDEN].sort())
})
