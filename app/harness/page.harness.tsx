'use client'

// The browser tests' page: Garden itself, signed in as a made-up account whose server is this page.
// Built only with GARDEN_HARNESS=1 (next.config.ts), into out-harness/, so it never ships.
import { useEffect, useState } from 'react'
import Garden from '../Garden'
import type { OAuthSession } from '@/lib/oauth'

const DID = 'did:plc:harnessharnessharnessxx'

type Call = { path: string; body: unknown }
declare global { interface Window { harnessCalls: Call[] } }

function fakeSession(): OAuthSession {
  window.harnessCalls = []
  const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } })
  return {
    did: DID,
    async getTokenInfo() { return { scope: 'atproto repo:site.standard.document' } },
    async fetchHandler(path: string, init?: RequestInit) {
      const body = init?.body ? JSON.parse(String(init.body)) : null
      window.harnessCalls.push({ path, body })
      if (path.includes('listRecords')) return json({ records: [] })
      if (path.includes('putRecord')) return json({ uri: `at://${DID}/${body.collection}/${body.rkey}`, cid: 'bafyharness' })
      return json({})
    },
    async signOut() {},
  } as unknown as OAuthSession
}

export default function Harness() {
  const [session, setSession] = useState<OAuthSession | null>(null)
  useEffect(() => setSession(fakeSession()), [])
  if (!session) return null
  return <Garden session={session} handle="alice.test" onSignOut={() => {}} requestPublishScope={() => {}} />
}
