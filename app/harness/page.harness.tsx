'use client'

import { useEffect, useState } from 'react'
import Garden from '../Garden'
import type { OAuthSession } from '@/lib/oauth'
import { GARDEN_SCOPE, IDENTITY_SCOPE, SIGN_IN_SCOPE, serverWithoutSpaces } from '@/lib/scopes'

const DID = 'did:plc:harnessharnessharnessxx'

type Call = { path: string; body: unknown }
declare global { interface Window { harnessCalls: Call[]; harnessRepo: Map<string, { uri: string; value: unknown }>; harnessKeep: () => void; harnessHold?: (path: string) => Promise<void>; harnessBlobs: Map<string, { mimeType: string; base64: string }>; harnessOffline: (on: boolean) => void; harnessSpaces: Map<string, Map<string, { rkey: string; collection: string; value: unknown }>>; harnessMembers: Map<string, Map<string, { did: string; read: boolean; write: boolean }>>; harnessChatReplies?: { repo: string; rkey: string; value: Record<string, unknown> }[] } }

function cidOf(value: unknown): string {
  let h = 5381
  for (const ch of JSON.stringify(value)) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0
  return `bafyharness${h.toString(36)}`
}

function fakeSession(): OAuthSession {
  window.harnessCalls = []
  type Rec = { rkey: string; collection: string; value: unknown }
  type StoredBlob = { mimeType: string; base64: string }
  type Member = { did: string; read: boolean; write: boolean }
  let saved: { repo?: [string, { uri: string; value: unknown }][]; spaces?: [string, [string, Rec][]][]; blobs?: [string, StoredBlob][]; members?: [string, [string, Member][]][] } = {}
  try { saved = JSON.parse(sessionStorage.getItem('harness:server') ?? '{}') } catch {}
  const repo = new Map<string, { uri: string; value: unknown }>(saved.repo ?? [])
  const spaces = new Map<string, Map<string, Rec>>((saved.spaces ?? []).map(([k, v]) => [k, new Map(v)]))
  const blobs = new Map<string, StoredBlob>(saved.blobs ?? [])
  const members = new Map<string, Map<string, Member>>((saved.members ?? []).map(([k, v]) => [k, new Map(v)]))
  const keep = () => { try { sessionStorage.setItem('harness:server', JSON.stringify({ repo: [...repo], spaces: [...spaces].map(([k, v]) => [k, [...v]]), blobs: [...blobs], members: [...members].map(([k, v]) => [k, [...v]]) })) } catch {} }
  window.harnessSpaces = spaces
  window.harnessMembers = members
  window.harnessRepo = repo
  window.harnessKeep = keep
  window.harnessBlobs = blobs
  let offline = false
  window.harnessOffline = (on: boolean) => {
    offline = on
    window.dispatchEvent(new Event(on ? 'offline' : 'online'))
  }
  const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } })
  return {
    did: DID,
    async getTokenInfo() { return { scope: new URLSearchParams(window.location.search).get('scope') === 'narrow' ? `${IDENTITY_SCOPE} ${GARDEN_SCOPE}` : SIGN_IN_SCOPE } },
    async fetchHandler(path: string, init?: RequestInit) {
      if (offline) throw new TypeError('Failed to fetch')
      await window.harnessHold?.(path)
      if (path.includes('com.atproto.repo.uploadBlob') && init?.body instanceof Blob) {
        const bytes = new Uint8Array(await init.body.arrayBuffer())
        let binary = ''
        for (const b of bytes) binary += String.fromCharCode(b)
        const base64 = btoa(binary)
        const cid = cidOf(base64).replace('bafyharness', 'bafyblob')
        blobs.set(cid, { mimeType: init.body.type, base64 })
        window.harnessCalls.push({ path, body: null })
        queueMicrotask(keep)
        return json({ blob: { $type: 'blob', ref: { $link: cid }, mimeType: init.body.type, size: bytes.length } })
      }
      if (path.includes('com.atproto.repo.getRecord')) {
        const q = new URL(path, 'http://x').searchParams
        const r = repo.get(`at://${q.get('repo')}/${q.get('collection')}/${q.get('rkey')}`)
        return r ? json({ uri: r.uri, cid: cidOf(r.value), value: r.value }) : new Response(JSON.stringify({ error: 'RecordNotFound', message: 'no such record' }), { status: 400, headers: { 'content-type': 'application/json' } })
      }
      if (path.includes('com.atproto.space.getBlob') || path.includes('com.atproto.sync.getBlob')) {
        window.harnessCalls.push({ path, body: null })
        const stored = blobs.get(String(new URL(path, 'http://x').searchParams.get('cid')))
        if (!stored) return new Response(JSON.stringify({ error: 'BlobNotFound' }), { status: 400, headers: { 'content-type': 'application/json' } })
        const binary = atob(stored.base64)
        return new Response(Uint8Array.from(binary, (c) => c.charCodeAt(0)), { status: 200, headers: { 'content-type': stored.mimeType } })
      }
      const body = init?.body ? JSON.parse(String(init.body)) : null
      window.harnessCalls.push({ path, body })
      queueMicrotask(keep)
      if (path.includes('com.atproto.space.') && new URLSearchParams(window.location.search).get('spaces') === '404')
        return new Response(JSON.stringify({ error: 'MethodNotImplemented', message: 'Method Not Implemented' }), { status: 404, headers: { 'content-type': 'application/json' } })
      if (path.includes('com.atproto.memberspace.')) {
        const q = new URL(path, 'http://x').searchParams
        const ref = String(body?.space ?? q.get('space') ?? '')
        if (!spaces.has(ref)) return new Response(JSON.stringify({ error: 'SpaceNotFound', message: 'no such space' }), { status: 400, headers: { 'content-type': 'application/json' } })
        const members = window.harnessMembers.get(ref) ?? new Map<string, { did: string; read: boolean; write: boolean }>()
        window.harnessMembers.set(ref, members)
        if (path.includes('memberspace.putMembers')) for (const m of body.members) members.set(m.did, m)
        if (path.includes('memberspace.removeMembers')) for (const d of body.dids) members.delete(d)
        if (path.includes('memberspace.listMembers')) return json({ members: [...members.values()] })
        return json({})
      }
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
        if (path.includes('space.createRecord')) {
          const rkey = `3m${Date.now().toString(36)}${space.size}`
          space.set(rkey, { rkey, collection: body.collection, value: body.record })
          return json({ uri: `${ref}/${DID}/${body.collection}/${rkey}`, cid: cidOf(body.record) })
        }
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
      if (path.includes('com.atproto.server.getServiceAuth')) {
        const q = new URL(path, 'http://x').searchParams
        return json({ token: `harness-token ${q.get('aud')} ${q.get('lxm')}` })
      }
      if (path.includes('com.atproto.repo.createRecord')) {
        const uri = `at://${DID}/${body.collection}/${body.rkey}`
        if (repo.has(uri)) return new Response(JSON.stringify({ error: 'InvalidRequest', message: 'Record already exists' }), { status: 400, headers: { 'content-type': 'application/json' } })
        repo.set(uri, { uri, value: body.record })
        keep()
        return json({ uri, cid: 'bafyharness' })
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
  return <Garden session={session} handle="alice.test" onSignOut={() => {}} gardenOffered={!serverWithoutSpaces()}
    siteStarter={new URLSearchParams(window.location.search).get('starter')}
    chatMemberReader={async (space, repo) => (window.harnessChatReplies ?? []).filter((r) => r.repo === repo)
      .map((r) => ({ uri: `${space}/${repo}/place.stream.chat.message/${r.rkey}`, cid: `bafyreply${r.rkey}`, repo, value: r.value }))}
    approveProposal={new URLSearchParams(window.location.search).has('merge') ? undefined
      : async (p, targetHead) => { window.harnessCalls.push({ path: 'harness.approve', body: { ...p, targetHead } }); await new Promise((r) => setTimeout(r, 400)) }} />
}
