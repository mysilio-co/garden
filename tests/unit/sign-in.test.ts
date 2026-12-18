import { afterEach, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { GARDEN_SCOPE, SIGN_IN_SCOPE, SIGN_IN_SCOPE_NO_GARDEN, markServerLimit, serverLimit } from '@/lib/scopes'
import { PENDING_VIEW, arrive, leaveToSignIn, type SignInClient } from '@/lib/sign-in'
import { endSession } from '@/lib/session'

const DID = 'did:plc:signinsigninsigninsignin'
const NARROW = `atproto ${GARDEN_SCOPE} blob:image/*`
const storage = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) }, removeItem: (k: string) => { m.delete(k) } }
}
const g = globalThis as unknown as Record<string, unknown>
const saved = { localStorage: g.localStorage, sessionStorage: g.sessionStorage, window: g.window }
beforeEach(() => { g.localStorage = storage(); g.sessionStorage = storage(); g.window = { location: { hash: '' } } })
afterEach(() => { Object.assign(g, saved) })

const sessionWith = (scope: string) => ({ did: DID, getTokenInfo: async () => ({ scope }), signOut: async () => {} }) as never
const answered = (error: string) => Object.assign(new Error(error), { params: new URLSearchParams({ error }) })
const refused = () => new Error('invalid_scope: not supported')

type Load = { returns?: string; fails?: Error; held?: string }
/** A browser's client for one page load: what comes back from the server, or the session kept from before. */
function client(load: Load, accepts: (scope: string) => boolean | Error = () => true) {
  const asked: string[] = []
  const kept = load.held === undefined ? undefined : { session: sessionWith(load.held) }
  const c: SignInClient = {
    init: async () => {
      if (load.fails) throw load.fails
      return load.returns === undefined ? kept : { session: sessionWith(load.returns), state: 'alice.test' }
    },
    initRestore: async () => kept,
    signIn: async (_who, { scope }) => {
      asked.push(scope)
      const ok = accepts(scope)
      if (ok !== true) throw ok || refused()
    },
  }
  return { c, asked, open: () => arrive(c, () => {}) }
}

test('someone who signed in for everything is not asked again, on return or on any later opening', async () => {
  const back = client({ returns: SIGN_IN_SCOPE })
  assert.equal((await back.open()).kind, 'signed-in')
  const later = client({ held: SIGN_IN_SCOPE })
  assert.equal((await later.open()).kind, 'signed-in')
  assert.deepEqual([...back.asked, ...later.asked], [])
})

test('someone signed in with a smaller grant is sent to their server once, on opening, for everything', async () => {
  const first = client({ held: NARROW })
  await first.open()
  assert.deepEqual(first.asked, [SIGN_IN_SCOPE])
  await client({ returns: SIGN_IN_SCOPE }).open()
  const later = client({ held: SIGN_IN_SCOPE })
  await later.open()
  assert.deepEqual(later.asked, [])
})

test('if they say no there, Garden opens with the grant they had, and does not ask again', async () => {
  await client({ held: NARROW }).open()
  const no = client({ fails: answered('access_denied'), held: NARROW })
  assert.equal((await no.open()).kind, 'signed-in')
  g.sessionStorage = storage()
  const later = client({ held: NARROW })
  assert.equal((await later.open()).kind, 'signed-in')
  assert.deepEqual([...no.asked, ...later.asked], [])
})

test('coming back without answering opens Garden instead of sending them away again', async () => {
  await client({ held: NARROW }).open()
  const back = client({ held: NARROW })
  assert.equal((await back.open()).kind, 'signed-in')
  assert.deepEqual(back.asked, [])
})

test('a failed connection on opening keeps Garden open, and the next visit asks', async () => {
  const down = client({ held: NARROW }, () => new Error('network error'))
  assert.equal((await down.open()).kind, 'signed-in')
  g.sessionStorage = storage()
  const next = client({ held: NARROW })
  await next.open()
  assert.deepEqual(next.asked, [SIGN_IN_SCOPE])
})

test('a server that refuses the larger grant on opening leaves the garden it already gave', async () => {
  const c = client({ held: NARROW }, () => false)
  assert.equal((await c.open()).kind, 'signed-in')
  assert.equal(serverLimit(), 'none')
  g.sessionStorage = storage()
  const later = client({ held: NARROW })
  await later.open()
  assert.deepEqual(later.asked, [])
})

test('a server that grants less than it was asked is not asked again on every opening', async () => {
  await client({ returns: 'atproto' }).open()
  assert.equal(serverLimit(), 'no-garden')
  const later = client({ held: 'atproto' })
  await later.open()
  assert.deepEqual(later.asked, [])
})

test('the page the person was on comes back after the one request', async () => {
  g.window = { location: { hash: '#/settings' } }
  await client({ held: NARROW }).open()
  assert.equal((g.sessionStorage as Storage).getItem(PENDING_VIEW), '#/settings')
})

test('a server that refuses private gardens before the redirect is asked for the rest in the same press', async () => {
  const c = client({}, (scope) => !scope.includes('space:'))
  await leaveToSignIn(c.c, 'alice.test')
  assert.deepEqual(c.asked, [SIGN_IN_SCOPE, SIGN_IN_SCOPE_NO_GARDEN])
  assert.equal(serverLimit(), 'no-garden')
})

test('a server that knows none of the permissions still signs in, by identity alone', async () => {
  const c = client({}, (scope) => scope === 'atproto')
  await leaveToSignIn(c.c, 'alice.test')
  assert.deepEqual(c.asked, [SIGN_IN_SCOPE, SIGN_IN_SCOPE_NO_GARDEN, 'atproto'])
})

test('any other refusal before the redirect is reported, and nothing smaller is asked', async () => {
  const c = client({}, () => new Error('network error'))
  await assert.rejects(leaveToSignIn(c.c, 'alice.test'), /network error/)
  assert.deepEqual(c.asked, [SIGN_IN_SCOPE])
  assert.equal(serverLimit(), 'none')
})

test('a first sign-in the server sends back says what to do', async () => {
  assert.deepEqual(await client({ fails: answered('access_denied') }).open(), { kind: 'signed-out', message: 'Sign-in cancelled.' })
  assert.equal(serverLimit(), 'none')
  assert.match(JSON.stringify(await client({ fails: answered('invalid_scope') }).open()), /no private gardens; sign in again/)
  assert.equal(serverLimit(), 'no-garden')
})

test('signing out forgets what was asked and what the server refused', async () => {
  await client({ returns: 'atproto' }).open()
  markServerLimit('identity-only')
  await endSession(sessionWith('atproto'))
  assert.equal(serverLimit(), 'none')
  const next = client({ held: NARROW })
  await next.open()
  assert.deepEqual(next.asked, [SIGN_IN_SCOPE])
})
