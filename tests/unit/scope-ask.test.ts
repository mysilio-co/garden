import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FULL_SCOPE, PUBLISH_COLLECTIONS, PUBLISH_SCOPE, REPOSITORY_SCOPES, SIGN_IN_SCOPE, scopeToAsk } from '@/lib/scopes'

const parts = (scope: string) => scope.split(' ')
const publishParts = PUBLISH_COLLECTIONS.map((c) => `repo:${c}`)

test('asking to publish after the repository grant keeps every repository permission', () => {
  const asked = parts(scopeToAsk('publish', FULL_SCOPE, false))
  for (const s of REPOSITORY_SCOPES) assert.ok(asked.includes(s), `the publish ask drops ${s}`)
  for (const s of publishParts) assert.ok(asked.includes(s), `the publish ask lacks ${s}`)
})

test('asking for repositories after a publish-only grant keeps the publishing permissions', () => {
  const asked = parts(scopeToAsk('repositories', PUBLISH_SCOPE, false))
  for (const s of publishParts) assert.ok(asked.includes(s), `the repository ask drops ${s}`)
  for (const s of REPOSITORY_SCOPES) assert.ok(asked.includes(s), `the repository ask lacks ${s}`)
})

test('a later ask never drops anything already granted, whatever was granted', () => {
  for (const granted of [SIGN_IN_SCOPE, PUBLISH_SCOPE, FULL_SCOPE, `${SIGN_IN_SCOPE} ${REPOSITORY_SCOPES.join(' ')}`]) {
    for (const kind of ['publish', 'repositories'] as const) {
      const asked = parts(scopeToAsk(kind, granted, false))
      for (const s of parts(granted)) assert.ok(asked.includes(s), `${kind} after "${granted.slice(0, 40)}..." drops ${s}`)
    }
  }
})

test('asking to publish from sign-in alone asks for the publish scope', () => {
  assert.deepEqual(parts(scopeToAsk('publish', SIGN_IN_SCOPE, false)).sort(), parts(PUBLISH_SCOPE).sort())
})

test('on a server without private gardens, no later ask brings the garden back', () => {
  for (const kind of ['publish', 'repositories'] as const) {
    const asked = parts(scopeToAsk(kind, 'atproto', true))
    assert.ok(!asked.some((s) => s.startsWith('space:')), `${kind} asks for a garden on a server without one`)
  }
})

test('a space scope the client no longer declares is never asked again', () => {
  const older = 'space:garden.mysilio.space.garden?collection=site.standard.document&collection=pub.leaflet.comment&collection=at.margin.note&collection=community.lexicon.bookmarks.bookmark&manage=create&manage=update'
  for (const kind of ['publish', 'repositories'] as const) assert.ok(!parts(scopeToAsk(kind, `atproto ${older} blob:image/*`, false)).includes(older), `${kind} re-asks the older space scope`)
})

test('on a server without private gardens, a space part already granted is not asked again', () => {
  for (const kind of ['publish', 'repositories'] as const) {
    const asked = parts(scopeToAsk(kind, FULL_SCOPE, true))
    assert.ok(!asked.some((s) => s.startsWith('space:')), `${kind} re-asks a space part`)
  }
})
