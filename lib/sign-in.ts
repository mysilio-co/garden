import { knownHandle, rememberHandle } from './handles'
import type { OAuthSession } from './oauth'
import { SIGN_IN_SCOPE, grantsAll, grantsGarden, markServerLimit, markServerWithoutSpaces, nextLimit, serverLimit, serverWithoutSpaces, signInScope } from './scopes'

export type SignInClient = {
  init: () => Promise<{ session: OAuthSession; state?: string | null } | undefined>
  initRestore: () => Promise<{ session: OAuthSession } | undefined>
  signIn: (who: string, options: { state: string; scope: string }) => Promise<unknown>
}
export type Arrival =
  | { kind: 'signed-out'; message?: string }
  | { kind: 'signed-in'; session: OAuthSession; handle: string | null }

const ASKED = 'garden:asked:'
const RENEWING = 'garden:renewing'
export const PENDING_VIEW = 'garden:pending-view'

const markAsked = (did: string) => { try { localStorage.setItem(ASKED + did, SIGN_IN_SCOPE) } catch {} }
const alreadyAsked = (did: string) => { try { return localStorage.getItem(ASKED + did) === SIGN_IN_SCOPE } catch { return true } }
export const forgetAsked = (did: string) => { try { localStorage.removeItem(ASKED + did) } catch {} }

const renewing = () => { try { return sessionStorage.getItem(RENEWING) } catch { return null } }
function startRenewing(did: string): boolean {
  try {
    sessionStorage.setItem(RENEWING, did)
    if (window.location.hash) sessionStorage.setItem(PENDING_VIEW, window.location.hash)
    return true
  } catch { return false }
}
const doneRenewing = () => { try { sessionStorage.removeItem(RENEWING) } catch {} }

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err))
const refusesScope = (err: unknown) => /scope/i.test(messageOf(err))
const answerOf = (err: unknown) => { const p = (err as { params?: unknown } | null)?.params; return p instanceof URLSearchParams ? p.get('error') : null }

/** Opens Garden on page load. A session from before Garden asked for everything at sign-in is renewed here,
 * once; if the person or the server says no, or the person comes back, Garden opens with the grant they had. */
export async function arrive(client: SignInClient, leaving: () => void): Promise<Arrival> {
  let result: Awaited<ReturnType<SignInClient['init']>>
  try {
    result = await client.init()
  } catch (err) {
    const did = renewing()
    const held = did ? await client.initRestore().catch(() => undefined) : undefined
    if (did) { doneRenewing(); if (answerOf(err)) markAsked(did) }
    if (held) return signedIn(held.session)
    return { kind: 'signed-out', message: refusal(err) }
  }
  if (!result) return { kind: 'signed-out' }
  const { session, state } = result
  if (state) {
    doneRenewing()
    markAsked(session.did)
    const granted = await grantOf(session)
    if (granted !== null && !serverWithoutSpaces() && !grantsGarden(granted)) markServerWithoutSpaces()
    if (!state.startsWith('did:')) rememberHandle(session.did, state)
    return signedIn(session)
  }
  if (alreadyAsked(session.did) || renewing() || offline()) return signedIn(session)
  const granted = await grantOf(session)
  const wanted = signInScope(serverLimit())
  if (granted === null || grantsAll(granted, wanted) || !startRenewing(session.did)) return signedIn(session)
  leaving()
  const who = knownHandle(session.did) ?? session.did
  try { await client.signIn(who, { state: who, scope: wanted }) } catch (err) {
    if (refusesScope(err)) markAsked(session.did)
  }
  return signedIn(session)
}

/** Sends the person to their server, asking for less each time the server refuses a scope before they leave. */
export async function leaveToSignIn(client: SignInClient, handle: string): Promise<void> {
  for (;;) {
    const limit = serverLimit()
    try { await client.signIn(handle, { state: handle, scope: signInScope(limit) }); return } catch (err) {
      const next = refusesScope(err) ? nextLimit(limit) : null
      if (!next) throw err
      markServerLimit(next)
      if (serverLimit() !== next) throw err
    }
  }
}

function refusal(err: unknown): string {
  const error = answerOf(err)
  if (error === 'access_denied') return 'Sign-in cancelled.'
  const next = error === 'invalid_scope' ? nextLimit(serverLimit()) : null
  if (!next) return `Sign-in didn't finish: ${messageOf(err)}`
  markServerLimit(next)
  return next === 'no-garden' ? 'Your server has no private gardens; sign in again.' : 'Your server allows sign-in only; sign in again.'
}

const signedIn = (session: OAuthSession): Arrival => ({ kind: 'signed-in', session, handle: knownHandle(session.did) })
const grantOf = (session: OAuthSession) => session.getTokenInfo(false).then((info) => String(info.scope ?? ''), () => null)
const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false
