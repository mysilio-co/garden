'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { OAuthCallbackError } from '@atproto/oauth-client-browser'
import Garden from './Garden'
import Login from './legacy/Login'
import { Loader } from './legacy/elements'
import {
  SIGN_IN_SCOPE,
  knownHandle,
  makeClient,
  rememberHandle,
  wrongOrigin,
  type OAuthSession,
} from '@/lib/oauth'
import { endSession } from '@/lib/session'
import { afterSignIn, grantsGarden, keepGranted, markAskedForGarden, markServerWithoutSpaces, retryScopeAfterStartError, scopeToAsk, serverWithoutSpaces, signInScope, takeAskedForGarden } from '@/lib/scopes'

type State =
  | { kind: 'starting' }
  | { kind: 'signed-out'; message?: string }
  | { kind: 'redirecting' }
  | { kind: 'signed-in'; session: OAuthSession; handle: string | null }


export default function Home() {
  const [state, setState] = useState<State>({ kind: 'starting' })
  const client = useRef<ReturnType<typeof makeClient> | null>(null)

  useEffect(() => {
    const elsewhere = wrongOrigin()
    if (elsewhere) {
      window.location.replace(elsewhere)
      return
    }
    const c = makeClient(() => setState({ kind: 'signed-out', message: 'Your session ended. Sign in again.' }))
    client.current = c
    c.init()
      .then(async (result) => {
        const asked = takeAskedForGarden()
        if (!result) return setState({ kind: 'signed-out' })
        const { session, state: typed } = result
        if (asked && !serverWithoutSpaces()) {
          const info = await session.getTokenInfo(false).catch(() => null)
          if (info && afterSignIn({ askedForGarden: true, grantedScope: String(info.scope) }).withoutSpaces) markServerWithoutSpaces()
        }
        if (typed) rememberHandle(session.did, typed)
        setState({ kind: 'signed-in', session, handle: typed ?? knownHandle(session.did) })
      })
      .catch((err: unknown) => {
        const error = err instanceof OAuthCallbackError ? err.params.get('error') : null
        const r = afterSignIn({ askedForGarden: !serverWithoutSpaces(), error: error ?? 'error', errorMessage: messageOf(err) })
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
      if (!serverWithoutSpaces()) markAskedForGarden()
      await c.signIn(handle, { state: handle, scope: signInScope(serverWithoutSpaces()) })
    } catch (err) {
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

  async function requestScope(session: OAuthSession, handle: string | null, scopeFor: (granted: string) => string) {
    const c = client.current
    if (!c) return
    const who = handle ?? session.did
    const scope = scopeFor(await session.getTokenInfo(false).then((info) => String(info.scope ?? ''), () => ''))
    if (grantsGarden(scope)) markAskedForGarden()
    await c.signIn(who, { state: who, scope })
  }

  if (state.kind === 'signed-in') {
    return (
      <Garden
        session={state.session}
        handle={state.handle}
        onSignOut={() => signOut(state.session)}
        requestPublishScope={() => requestScope(state.session, state.handle, (granted) => scopeToAsk('publish', granted, serverWithoutSpaces()))}
        gardenOffered={!serverWithoutSpaces()}
        requestRepositoryScope={() => requestScope(state.session, state.handle, (granted) => scopeToAsk('repositories', granted, serverWithoutSpaces()))}
        requestGardenScope={() => requestScope(state.session, state.handle, (granted) => keepGranted(SIGN_IN_SCOPE, granted, false))}
      />
    )
  }

  if (state.kind === 'starting') {
    return (
      <div className="page" id="page">
        <Loader className="flex flex-row justify-center mt-36" label="Loading" />
      </div>
    )
  }

  return (
    <Login onSubmit={signIn} loggingIn={state.kind === 'redirecting'} disabled={state.kind !== 'signed-out'}
      message={state.kind === 'signed-out' ? state.message : undefined} />
  )
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
