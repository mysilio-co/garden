// Signing out ends the session, forgets the remembered handle, and forgets that this browser's server had no
// private gardens, so the next sign-in asks for the garden again. Found by mutation: with the clearing removed
// from sign-out, every earlier test still passed, because they tested the clearing function, not sign-out.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { endSession } from '@/lib/session'
import { markServerWithoutSpaces, serverWithoutSpaces } from '@/lib/scopes'

const DID = 'did:plc:signoutsignoutsignoutxx'
function withStorage(run: (store: Map<string, string>) => Promise<void>) {
  const store = new Map<string, string>()
  const g = globalThis as unknown as { localStorage?: unknown }
  const saved = g.localStorage
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) }, removeItem: (k: string) => { store.delete(k) } }
  return run(store).finally(() => { g.localStorage = saved })
}

test('sign-out ends the session, forgets the handle, and clears the no-gardens mark', () => withStorage(async (store) => {
  let ended = false
  store.set(`garden:handle:${DID}`, 'alice.test')
  markServerWithoutSpaces()
  await endSession({ did: DID, signOut: async () => { ended = true } } as never)
  assert.equal(ended, true)
  assert.equal(serverWithoutSpaces(), false)
  assert.ok(![...store.keys()].some((k) => k.includes(DID)), `the handle is still remembered: ${[...store.keys()].join(', ')}`)
}))

test('sign-out clears the mark even when the server fails to end the session', () => withStorage(async () => {
  markServerWithoutSpaces()
  await endSession({ did: DID, signOut: async () => { throw new Error('server unreachable') } } as never).catch(() => {})
  assert.equal(serverWithoutSpaces(), false)
}))
