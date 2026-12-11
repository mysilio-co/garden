'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { OAuthCallbackError } from '@atproto/oauth-client-browser'
import Garden from './Garden'
import Login from './legacy/Login'
import { Loader } from './legacy/elements'
import {
  HANDLE_RESOLVER,
  PUBLISH_SCOPE,
  SIGN_IN_SCOPE,
  knownHandle,
  makeClient,
  rememberHandle,
  wrongOrigin,
  type OAuthSession,
} from '@/lib/oauth'
import { endSession } from '@/lib/session'
import { afterSignIn, grantsGarden, markAskedForGarden, markServerWithoutSpaces, PUBLISH_SCOPE_NO_GARDEN, retryScopeAfterStartError, serverWithoutSpaces, signInScope, takeAskedForGarden } from '@/lib/scopes'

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
      await endSession(session)
    } finally {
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

  // As legacy's index page did while it didn't yet know whether anyone was signed in: the loader, never the
  // login, until the stored session is restored or found absent. The static export renders this state too.
  if (state.kind === 'starting') {
    return (
      <div className="page" id="page">
        <Loader className="flex flex-row justify-center mt-36" label="Loading" />
      </div>
    )
  }

  return (
    <Login onSubmit={signIn} loggingIn={state.kind === 'redirecting'} disabled={state.kind !== 'signed-out'}
      message={state.kind === 'signed-out' ? state.message : undefined} resolverHost={resolverHost} />
  )
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
