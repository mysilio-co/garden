// A server that doesn't offer private gardens yet: Garden signs in for identity alone and keeps notes in the
// browser. The scopes it asks for.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { grantsGarden, PUBLISH_SCOPE_NO_GARDEN, SIGN_IN_SCOPE } from '@/lib/scopes'

test('a grant is read as including the garden only when it names the garden space', () => {
  assert.equal(grantsGarden(SIGN_IN_SCOPE), true)
  assert.equal(grantsGarden('atproto'), false)
  assert.equal(grantsGarden(PUBLISH_SCOPE_NO_GARDEN), false)
})

test("Publish's scope for a server without gardens asks for the two public collections and no space", () => {
  assert.match(PUBLISH_SCOPE_NO_GARDEN, /repo:site\.standard\.publication/)
  assert.match(PUBLISH_SCOPE_NO_GARDEN, /repo:site\.standard\.document/)
  assert.doesNotMatch(PUBLISH_SCOPE_NO_GARDEN, /space:/)
})
