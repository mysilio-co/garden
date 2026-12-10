// Publishing a note writes it to the person's own PDS as a public site.standard.document with Leaflet
// content, keyed by the note's own record key, so links to it from other notes resolve. Nothing is written
// except when the person clicks Publish or Unpublish.
import { contentText } from './leaflet'
import type { OAuthSession } from './oauth'
import type { Note } from './store'

export const COLLECTION = 'site.standard.document'

export async function canPublish(session: OAuthSession): Promise<boolean> {
  try {
    const info = await session.getTokenInfo(false)
    return String(info.scope).split(' ').includes('repo:' + COLLECTION)
  } catch {
    return false
  }
}

async function xrpc<T>(session: OAuthSession, path: string, body?: unknown): Promise<T> {
  const res = await session.fetchHandler(path, body === undefined ? { method: 'GET' } : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  const text = await res.text()
  if (!res.ok) {
    let msg = text
    try { const j = JSON.parse(text); msg = j.message || j.error || text } catch {}
    throw new Error(`${res.status}: ${msg}`)
  }
  return (text ? JSON.parse(text) : {}) as T
}

export interface Publication { uri: string; name: string; url: string }

/** The person's own publications (site.standard.publication), read from their repo. */
export async function listPublications(session: OAuthSession): Promise<Publication[]> {
  const q = new URLSearchParams({ repo: session.did, collection: 'site.standard.publication', limit: '50' })
  const r = await xrpc<{ records: { uri: string; value: { name?: string; url?: string } }[] }>(
    session, `/xrpc/com.atproto.repo.listRecords?${q}`)
  return r.records.map((x) => ({ uri: x.uri, name: String(x.value.name ?? ''), url: String(x.value.url ?? '') }))
}

export function recordFor(note: Note, site: string, now: string) {
  const record: Record<string, unknown> = {
    $type: COLLECTION,
    site,
    path: `/${note.rkey}`,
    title: note.title || 'Untitled',
    publishedAt: note.publishedAt ?? now,
    updatedAt: now,
    content: note.content,
    textContent: contentText(note.content),
  }
  if (note.tags.length) record.tags = note.tags
  return record
}

export async function publish(session: OAuthSession, note: Note, site: string): Promise<{ uri: string; cid: string; at: string }> {
  const now = new Date().toISOString()
  const r = await xrpc<{ uri: string; cid: string }>(session, '/xrpc/com.atproto.repo.putRecord', {
    repo: session.did, collection: COLLECTION, rkey: note.rkey, record: recordFor(note, site, now),
  })
  return { ...r, at: now }
}

export async function unpublish(session: OAuthSession, note: Note): Promise<void> {
  await xrpc(session, '/xrpc/com.atproto.repo.deleteRecord', { repo: session.did, collection: COLLECTION, rkey: note.rkey })
}
