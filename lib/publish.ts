// Publishing a note writes it to the person's own PDS as a public site.standard.document with Leaflet
// content, keyed by the note's own record key, so links to it from other notes resolve. Every note belongs
// to a publication (site.standard.publication): one the person already has, or one they name in the first
// Publish. No note goes out as a bare document with only a web address. Nothing is written except when the
// person clicks Publish or Unpublish.
import { contentText, type Content, type Json } from './leaflet'
import type { OAuthSession } from './oauth'
import { PUBLISH_COLLECTIONS } from './scopes'
import type { Note } from './store'
import { nextTid } from './tid'

export const COLLECTION = 'site.standard.document'
export const PUBLICATION = 'site.standard.publication'

/** Whether this session may write both collections Publish needs. */
export async function canPublish(session: OAuthSession): Promise<boolean> {
  try {
    const info = await session.getTokenInfo(false)
    const granted = String(info.scope).split(' ')
    return PUBLISH_COLLECTIONS.every((c) => granted.includes('repo:' + c))
  } catch {
    return false
  }
}

/** The AT address of a site.standard.publication record, or null for anything else (a web address included). */
export function publicationUri(site: string): string | null {
  return /^at:\/\/did:[a-z0-9]+:[A-Za-z0-9._:%-]+\/site\.standard\.publication\/[A-Za-z0-9._:~-]+$/.test(site) ? site : null
}

export interface NewPublication { name: string; url: string; description?: string }

/** A new publication's fields, or the reason they can't be published yet. */
export function checkPublication(p: NewPublication): string | null {
  if (!p.name.trim()) return 'Give the publication a name.'
  if (!/^https:\/\/[^\s/]+(\/\S*)?$/.test(p.url.trim())) return 'Give its web address, starting https://'
  return null
}

export function publicationRecord(p: NewPublication) {
  const record: Record<string, unknown> = { $type: PUBLICATION, name: p.name.trim(), url: p.url.trim().replace(/\/+$/, '') }
  if (p.description?.trim()) record.description = p.description.trim()
  return record
}

/** Writes a new publication record, on the person's click, and returns its AT address. */
export async function createPublication(session: OAuthSession, p: NewPublication): Promise<Publication> {
  const problem = checkPublication(p)
  if (problem) throw new Error(problem)
  const record = publicationRecord(p)
  const r = await xrpc<{ uri: string }>(session, '/xrpc/com.atproto.repo.putRecord', {
    repo: session.did, collection: PUBLICATION, rkey: nextTid(), record,
  })
  return { uri: r.uri, name: String(record.name), url: String(record.url), description: record.description as string | undefined, value: record }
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

export interface Publication { uri: string; name: string; url: string; description?: string; value?: Record<string, unknown> }

export const rkeyOf = (uri: string) => uri.split('/').pop() ?? ''

/** The person's own publications (site.standard.publication), read from their repo, with each whole record. */
export async function listPublications(session: OAuthSession): Promise<Publication[]> {
  const q = new URLSearchParams({ repo: session.did, collection: 'site.standard.publication', limit: '50' })
  const r = await xrpc<{ records: { uri: string; value: Record<string, unknown> }[] }>(
    session, `/xrpc/com.atproto.repo.listRecords?${q}`)
  return r.records.map((x) => ({
    uri: x.uri, name: String(x.value.name ?? ''), url: String(x.value.url ?? ''),
    description: typeof x.value.description === 'string' ? x.value.description : undefined, value: x.value,
  }))
}

/** A publication's record with its name, web address and description changed. Every other field (a theme,
 * an icon, another app's additions) is kept as it was. */
export function editedPublicationRecord(value: Record<string, unknown>, p: NewPublication): Record<string, unknown> {
  const { description: _old, ...rest } = value
  return { ...rest, ...publicationRecord(p) }
}

/** Saves a publication's changed fields, on the person's click, under the same record key. */
export async function updatePublication(session: OAuthSession, pub: Publication, p: NewPublication): Promise<Publication> {
  const problem = checkPublication(p)
  if (problem) throw new Error(problem)
  const record = editedPublicationRecord(pub.value ?? { $type: PUBLICATION }, p)
  await xrpc(session, '/xrpc/com.atproto.repo.putRecord', { repo: session.did, collection: PUBLICATION, rkey: rkeyOf(pub.uri), record })
  return { uri: pub.uri, name: String(record.name), url: String(record.url), description: record.description as string | undefined, value: record }
}

/** A copy of the content in which links to the given notes are plain text: no address, the words kept. */
export function withoutLinksTo(content: Content, uris: Set<string>): Content {
  if (!uris.size) return content
  const walk = (v: Json): Json => {
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === 'object') {
      if (Array.isArray(v.facets)) {
        const facets = (v.facets as Json[])
          .map((f) => {
            if (!f || typeof f !== 'object' || Array.isArray(f) || !Array.isArray(f.features)) return f
            const features = (f.features as Json[]).filter((x) =>
              !(x && typeof x === 'object' && !Array.isArray(x) && x.$type === 'pub.leaflet.richtext.facet#atMention' && uris.has(String(x.atURI))))
            return { ...f, features }
          })
          .filter((f) => !(f && typeof f === 'object' && !Array.isArray(f) && Array.isArray(f.features) && f.features.length === 0))
        return Object.fromEntries(Object.entries({ ...v, facets }).map(([k, x]) => [k, k === 'facets' ? x : walk(x)]))
      }
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
    }
    return v
  }
  return walk(content as unknown as Json) as unknown as Content
}

/** A post's address from its title: lowercase, each run of other characters one hyphen. */
export const slugOf = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

/** A note's address in a publication: the one it has; for a note published before addresses came from
 * titles, its record key; otherwise one made from its title now, with -2, -3 and so on if `taken` has it. */
export function postPath(note: Note, taken: Set<string>): string {
  if (note.publishedPath) return note.publishedPath
  if (note.publishedAt) return `/${note.rkey}`
  const base = `/${slugOf(note.title) || note.rkey}`
  let path = base
  for (let i = 2; taken.has(path); i++) path = `${base}-${i}`
  return path
}

export function recordFor(note: Note, site: string, now: string, unlink: Set<string> = new Set()) {
  const record: Record<string, unknown> = {
    $type: COLLECTION,
    site,
    path: note.publishedPath ?? `/${note.rkey}`,
    title: note.title || 'Untitled',
    publishedAt: note.publishedAt ?? now,
    updatedAt: now,
    content: withoutLinksTo(note.content, unlink),
    textContent: contentText(note.content),
  }
  if (note.tags.length) record.tags = note.tags
  return record
}

export async function publish(session: OAuthSession, note: Note, site: string, unlink: Set<string> = new Set()): Promise<{ uri: string; cid: string; at: string }> {
  if (!publicationUri(site)) throw new Error('A note is published in a publication; choose one or name a new one.')
  const now = new Date().toISOString()
  const r = await xrpc<{ uri: string; cid: string }>(session, '/xrpc/com.atproto.repo.putRecord', {
    repo: session.did, collection: COLLECTION, rkey: note.rkey, record: recordFor(note, site, now, unlink),
  })
  return { ...r, at: now }
}

export async function unpublish(session: OAuthSession, note: Note): Promise<void> {
  await xrpc(session, '/xrpc/com.atproto.repo.deleteRecord', { repo: session.did, collection: COLLECTION, rkey: note.rkey })
}
