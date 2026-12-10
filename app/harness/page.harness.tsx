'use client'

// The browser tests' page: Garden itself, signed in as a made-up account whose server is this page.
// Built only with GARDEN_HARNESS=1 (next.config.ts), into out-harness/, so it never ships.
import { useEffect, useState } from 'react'
import Garden from '../Garden'
import type { OAuthSession } from '@/lib/oauth'
import { PUBLISH_SCOPE } from '@/lib/scopes'

const DID = 'did:plc:harnessharnessharnessxx'

type Call = { path: string; body: unknown }
declare global { interface Window { harnessCalls: Call[] } }

// The made-up server keeps what Garden writes, in memory, so a later listRecords sees it. Every call is
// recorded in window.harnessCalls for the tests to read.
function fakeSession(): OAuthSession {
  window.harnessCalls = []
  const repo = new Map<string, { uri: string; value: unknown }>()
  const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } })
  return {
    did: DID,
    async getTokenInfo() { return { scope: PUBLISH_SCOPE } },
    async fetchHandler(path: string, init?: RequestInit) {
      const body = init?.body ? JSON.parse(String(init.body)) : null
      window.harnessCalls.push({ path, body })
      if (path.includes('listRecords')) {
        const collection = new URL(path, 'http://x').searchParams.get('collection')
        return json({ records: [...repo.values()].filter((r) => r.uri.split('/')[3] === collection) })
      }
      if (path.includes('putRecord')) {
        const uri = `at://${DID}/${body.collection}/${body.rkey}`
        repo.set(uri, { uri, value: body.record })
        return json({ uri, cid: 'bafyharness' })
      }
      if (path.includes('deleteRecord')) repo.delete(`at://${DID}/${body.collection}/${body.rkey}`)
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
