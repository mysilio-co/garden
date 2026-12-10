'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { OAuthCallbackError } from '@atproto/oauth-client-browser'
import Garden from './Garden'
import {
  HANDLE_RESOLVER,
  PUBLISH_SCOPE,
  SIGN_IN_SCOPE,
  forgetHandle,
  knownHandle,
  makeClient,
  rememberHandle,
  wrongOrigin,
  type OAuthSession,
} from '@/lib/oauth'
import { afterSignIn, clearServerWithoutSpaces, grantsGarden, markAskedForGarden, markServerWithoutSpaces, PUBLISH_SCOPE_NO_GARDEN, retryScopeAfterStartError, serverWithoutSpaces, signInScope, takeAskedForGarden } from '@/lib/scopes'

type State =
  | { kind: 'starting' }
  | { kind: 'signed-out'; message?: string }
  | { kind: 'redirecting' }
  | { kind: 'signed-in'; session: OAuthSession; handle: string | null }

const resolverHost = new URL(HANDLE_RESOLVER).host

export default function Home() {
  const [state, setState] = useState<State>({ kind: 'starting' })
  const client = useRef<ReturnType<typeof makeClient> | null>(null)

  useEffect(() => {
    const elsewhere = wrongOrigin()
    if (elsewhere) {
      window.location.replace(elsewhere)
      return
    }
    // init() runs once per page load: it finishes a sign-in coming back from the PDS, or restores
    // the last session.
    const c = makeClient(() => setState({ kind: 'signed-out', message: 'Your session ended. Sign in again.' }))
    client.current = c
    c.init()
      .then(async (result) => {
        const asked = takeAskedForGarden()
        if (!result) return setState({ kind: 'signed-out' })
        const { session, state: typed } = result
        // Asked for the garden and granted without it: the server dropped the scope, so it doesn't offer
        // private gardens yet. Notes stay in the browser, and Garden stops asking.
        if (asked && !serverWithoutSpaces()) {
          const info = await session.getTokenInfo(false).catch(() => null)
          if (info && afterSignIn({ askedForGarden: true, grantedScope: String(info.scope) }).withoutSpaces) markServerWithoutSpaces()
        }
        if (typed) rememberHandle(session.did, typed)
        setState({ kind: 'signed-in', session, handle: typed ?? knownHandle(session.did) })
      })
      .catch((err: unknown) => {
        // A refused consent comes back as an OAuth error on the redirect; no session is stored.
        const error = err instanceof OAuthCallbackError ? err.params.get('error') : null
        const r = afterSignIn({ askedForGarden: !serverWithoutSpaces(), error: error ?? 'error', errorMessage: messageOf(err) })
        // On invalid_scope the server doesn't offer private gardens yet: from now on, sign in for identity alone.
        if (r.withoutSpaces) markServerWithoutSpaces()
        setState({ kind: 'signed-out', message: r.message })
      })
  }, [])

  async function signIn(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const c = client.current
    const handle = String(new FormData(e.currentTarget).get('handle') ?? '').trim().replace(/^@/, '').toLowerCase()
    if (!c || !handle) return
    setState({ kind: 'redirecting' })
    try {
      // The handle rides along as OAuth state, so the page can show it on the way back.
      if (!serverWithoutSpaces()) markAskedForGarden()
      await c.signIn(handle, { state: handle, scope: signInScope(serverWithoutSpaces()) })
    } catch (err) {
      // A server that refuses the garden scope before the redirect: sign in for identity alone.
      const retry = retryScopeAfterStartError(messageOf(err), serverWithoutSpaces())
      if (retry) {
        markServerWithoutSpaces()
        try { return await c.signIn(handle, { state: handle, scope: retry }) } catch (again) { err = again }
      }
      setState({ kind: 'signed-out', message: `Couldn't start sign-in for ${handle}: ${messageOf(err)}` })
    }
  }

  async function signOut(session: OAuthSession) {
    try {
      await session.signOut() // revokes the tokens at the PDS and deletes the local session
    } finally {
      forgetHandle(session.did)
      // A server that had no private gardens may offer them by the next sign-in: ask again then.
      clearServerWithoutSpaces()
      setState({ kind: 'signed-out', message: 'Signed out.' })
    }
  }

  // The same sign-in, asking for a wider scope: Publish's, or the garden's for a session from an earlier build.
  async function requestScope(session: OAuthSession, handle: string | null, scope: string) {
    const c = client.current
    if (!c) return
    const who = handle ?? session.did
    if (grantsGarden(scope)) markAskedForGarden()
    await c.signIn(who, { state: who, scope })
  }

  if (state.kind === 'signed-in') {
    return (
      <Garden
        session={state.session}
        handle={state.handle}
        onSignOut={() => signOut(state.session)}
        requestPublishScope={() => requestScope(state.session, state.handle, serverWithoutSpaces() ? PUBLISH_SCOPE_NO_GARDEN : PUBLISH_SCOPE)}
        gardenOffered={!serverWithoutSpaces()}
        requestGardenScope={async () => {
          // Keep Publish's grant if the session has it: ask for the wider of the two.
          const info = await state.session.getTokenInfo(false).catch(() => null)
          const hasPublish = String(info?.scope ?? '').includes('repo:site.standard.document')
          await requestScope(state.session, state.handle, hasPublish ? PUBLISH_SCOPE : SIGN_IN_SCOPE)
        }}
      />
    )
  }

  return (
    <main className="login">
      <section className="login-panel" aria-labelledby="welcome" aria-live="polite">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="login-watermark" src="/mysilio-mark-white.svg" alt="" />
        <>
            <h1 id="welcome">
              <div className="login-welcome">Welcome to</div>
              <div className="login-wordmark">mysilio</div>
            </h1>
            <form onSubmit={signIn}>
              <label className="login-label" htmlFor="handle">
                Enter your handle to get started
              </label>
              <div className="login-row">
                <input
                  id="handle"
                  name="handle"
                  className="ipt"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="you.bsky.social"
                  required
                  disabled={state.kind !== 'signed-out'}
                />
                <button className="login-next" type="submit" disabled={state.kind !== 'signed-out'}>
                  {state.kind === 'redirecting' ? 'Opening your server' : 'Next'} <NextIcon />
                </button>
              </div>
              {state.kind === 'signed-out' && state.message ? (
                <p className="login-message" role="status">{state.message}</p>
              ) : null}
              <p className="login-legal">
                Your own server asks for your password, never Garden. Your handle is looked up through {resolverHost}.
              </p>
            </form>
        </>
      </section>
      <div className="login-art" aria-hidden="true" />
    </main>
  )
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function NextIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
      <path d="M8.5 15.167a7.173 7.173 0 0 1-7.167-7.166A7.173 7.173 0 0 1 8.5.834a7.173 7.173 0 0 1 7.167 7.167A7.173 7.173 0 0 1 8.5 15.167zm0-13.333a6.174 6.174 0 0 0-6.167 6.167c0 3.4 2.767 6.166 6.167 6.166s6.167-2.766 6.167-6.166c0-3.4-2.767-6.167-6.167-6.167z" />
      <path d="M7.66 10.853a.494.494 0 0 1-.353-.146.503.503 0 0 1 0-.707l2-2-2-2a.503.503 0 0 1 0-.707.503.503 0 0 1 .706 0l2.354 2.354a.503.503 0 0 1 0 .706l-2.354 2.354c-.1.1-.226.146-.353.146z" />
    </svg>
  )
}
