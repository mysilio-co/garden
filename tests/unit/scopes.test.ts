// The publishing rule (2026-12-10): Publish asks the server for the two collections it writes, and nothing else.
// Before aee743b the publish scope named site.standard.document only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PUBLISH_SCOPE, SIGN_IN_SCOPE } from '@/lib/scopes'

test('Publish asks for the two collections it writes, and nothing else; signing in asks for nothing more than who you are', () => {
  assert.deepEqual(PUBLISH_SCOPE.split(' ').sort(), ['atproto', 'repo:site.standard.document', 'repo:site.standard.publication'])
  assert.equal(SIGN_IN_SCOPE, 'atproto')
})
