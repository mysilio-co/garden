// A server that doesn't offer private gardens yet: Garden signs in for identity alone and keeps notes in the
// browser. The sign-in decisions, as pure functions, so each way a server can say no is covered without a server.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { afterSignIn, SIGN_IN_SCOPE, signInScope } from '@/lib/scopes'

test('sign-in asks for the garden unless this server is known to have none', () => {
  assert.equal(signInScope(false), SIGN_IN_SCOPE)
  assert.equal(signInScope(true), 'atproto')
})

test('a server that grants the sign-in but drops the garden scope is marked as having no gardens', () => {
  assert.equal(afterSignIn({ askedForGarden: true, grantedScope: 'atproto' }).withoutSpaces, true)
  assert.equal(afterSignIn({ askedForGarden: true, grantedScope: SIGN_IN_SCOPE }).withoutSpaces, false)
  assert.equal(afterSignIn({ askedForGarden: false, grantedScope: 'atproto' }).withoutSpaces, false)
})

test('a server that answers invalid_scope is marked, and the person is told to sign in again', () => {
  const r = afterSignIn({ askedForGarden: true, error: 'invalid_scope' })
  assert.equal(r.withoutSpaces, true)
  assert.match(r.message ?? '', /doesn't offer private gardens/)
})

test('a cancelled sign-in marks nothing', () => {
  const r = afterSignIn({ askedForGarden: true, error: 'access_denied' })
  assert.equal(r.withoutSpaces, false)
  assert.equal(r.message, 'Sign-in was cancelled. Nothing was saved.')
})
