'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import Garden from './Garden'
import Login from './legacy/Login'
import { Loader } from './legacy/elements'
import { makeClient, wrongOrigin, type OAuthSession } from '@/lib/oauth'
import { serverWithoutSpaces } from '@/lib/scopes'
import { endSession } from '@/lib/session'
import { arrive, leaveToSignIn } from '@/lib/sign-in'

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
    arrive(c, () => setState({ kind: 'starting' })).then(setState)
  }, [])

  async function signIn(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const c = client.current
    const handle = String(new FormData(e.currentTarget).get('handle') ?? '').trim().replace(/^@/, '').toLowerCase()
    if (!c || !handle) return
    setState({ kind: 'redirecting' })
    try { await leaveToSignIn(c, handle) } catch (err) {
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

  if (state.kind === 'signed-in') {
    return <Garden session={state.session} handle={state.handle} onSignOut={() => signOut(state.session)} gardenOffered={!serverWithoutSpaces()} />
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
