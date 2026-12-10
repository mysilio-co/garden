'use client'

// The browser tests' page: Garden itself, signed in as a made-up account whose server is this page.
// Built only with GARDEN_HARNESS=1 (next.config.ts), into out-harness/, so it never ships.
import { useEffect, useState } from 'react'
import Garden from '../Garden'
import type { OAuthSession } from '@/lib/oauth'
import { PUBLISH_SCOPE, serverWithoutSpaces } from '@/lib/scopes'

const DID = 'did:plc:harnessharnessharnessxx'

type Call = { path: string; body: unknown }
declare global { interface Window { harnessCalls: Call[]; harnessRepo: Map<string, { uri: string; value: unknown }>; harnessKeep: () => void; harnessOffline: (on: boolean) => void; harnessSpaces: Map<string, Map<string, { rkey: string; collection: string; value: unknown }>> } }

// A record's version, from its content, as a real server's cid is: any change to the record changes it.
function cidOf(value: unknown): string {
  let h = 5381
  for (const ch of JSON.stringify(value)) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0
  return `bafyharness${h.toString(36)}`
}

// The made-up server keeps what Garden writes, in memory, so a later listRecords sees it. Every call is
// recorded in window.harnessCalls for the tests to read.
function fakeSession(): OAuthSession {
  window.harnessCalls = []
  // Kept in this tab's session storage, so the server keeps its records across a reload, as a real one does.
  type Rec = { rkey: string; collection: string; value: unknown }
  let saved: { repo?: [string, { uri: string; value: unknown }][]; spaces?: [string, [string, Rec][]][] } = {}
  try { saved = JSON.parse(sessionStorage.getItem('harness:server') ?? '{}') } catch {}
  const repo = new Map<string, { uri: string; value: unknown }>(saved.repo ?? [])
  const spaces = new Map<string, Map<string, Rec>>((saved.spaces ?? []).map(([k, v]) => [k, new Map(v)]))
  const keep = () => { try { sessionStorage.setItem('harness:server', JSON.stringify({ repo: [...repo], spaces: [...spaces].map(([k, v]) => [k, [...v]]) })) } catch {} }
  window.harnessSpaces = spaces
  window.harnessRepo = repo
  window.harnessKeep = keep
  // A test takes the network away with harnessOffline(true) and brings it back with harnessOffline(false),
  // which fires the browser's online event, as a real reconnection does.
  let offline = false
  window.harnessOffline = (on: boolean) => {
    offline = on
    window.dispatchEvent(new Event(on ? 'offline' : 'online'))
  }
  const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } })
  return {
    did: DID,
    async getTokenInfo() { return { scope: PUBLISH_SCOPE } },
    async fetchHandler(path: string, init?: RequestInit) {
      const body = init?.body ? JSON.parse(String(init.body)) : null
      // harnessOffline(true): the network is gone, and every call fails as fetch does offline.
      if (offline) throw new TypeError('Failed to fetch')
      window.harnessCalls.push({ path, body })
      queueMicrotask(keep)
      // The garden's spaces, kept by space address and record key.
      // "?spaces=404": a server with no private gardens, whose space calls don't exist.
      if (path.includes('com.atproto.space.') && new URLSearchParams(window.location.search).get('spaces') === '404')
        return new Response(JSON.stringify({ error: 'MethodNotImplemented', message: 'Method Not Implemented' }), { status: 404, headers: { 'content-type': 'application/json' } })
      if (path.includes('com.atproto.space.')) {
        const q = new URL(path, 'http://x').searchParams
        const ref = String(body?.space ?? q.get('space') ?? '')
        const missing = () => new Response(JSON.stringify({ error: 'SpaceNotFound', message: 'no such space' }), { status: 400, headers: { 'content-type': 'application/json' } })
        if (path.includes('space.createSpace')) {
          const made = `at:space/${DID}/${body.spaceType}/${body.skey}`
          if (!spaces.has(made)) spaces.set(made, new Map())
          return json({ space: made })
        }
        const space = spaces.get(ref)
        if (!space) return missing()
        if (path.includes('space.getSpace')) return json({ space: ref, policy: { $type: 'com.atproto.personalspace.policy' } })
        if (path.includes('space.putRecord')) { space.set(body.rkey, { rkey: body.rkey, collection: body.collection, value: body.record }); return json({ uri: `${ref}/${DID}/${body.collection}/${body.rkey}`, cid: cidOf(body.record) }) }
        if (path.includes('space.deleteRecord')) { space.delete(body.rkey); return json({}) }
        if (path.includes('space.getRecord')) {
          const r = space.get(String(q.get('rkey')))
          return r ? json({ uri: `${ref}/${DID}/${r.collection}/${r.rkey}`, cid: cidOf(r.value), value: r.value }) : new Response(JSON.stringify({ error: 'RecordNotFound', message: 'no such record' }), { status: 400, headers: { 'content-type': 'application/json' } })
        }
        if (path.includes('space.listRecords')) return json({ records: [...space.values()].filter((r) => !q.get('collection') || r.collection === q.get('collection')).map((r) => ({ ...r, cid: cidOf(r.value) })) })
        return json({})
      }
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
  return <Garden session={session} handle="alice.test" onSignOut={() => {}} requestPublishScope={() => {}} requestGardenScope={() => {}} gardenOffered={!serverWithoutSpaces()} />
}
