import { contentText, type Content } from './leaflet'
import type { OAuthSession } from './oauth'
import { SPACE_TYPE } from './scopes'
import { GARDEN_RECORD, gardenRecord, type SiteSettings, sameSettings, settingsOf } from './garden-record'
import type { BlobRef, Note } from './store'

export type GardenKey = 'main' | 'compost'
export const DOCUMENT = 'site.standard.document'

/** A space's address, as the PDS writes it: at:space/<owner>/<type>/<key>. */
export const spaceRef = (did: string, key: string) => `at:space/${did}/${SPACE_TYPE}/${key}`

export class SpaceError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message) }
}

/** The note changed in the garden since this browser last read it: `remote` is the garden's version now. */
export class ChangedElsewhere extends Error {
  constructor(public remote: Note) { super('changed elsewhere') }
}

async function call<T>(session: OAuthSession, method: string, params?: Record<string, string>, body?: unknown): Promise<T> {
  const path = `/xrpc/${method}${params ? `?${new URLSearchParams(params)}` : ''}`
  const res = await session.fetchHandler(path, body === undefined ? { method: 'GET' } : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  const text = await res.text()
  let json: Record<string, unknown> = {}
  try { json = text ? JSON.parse(text) : {} } catch {}
  if (!res.ok) throw new SpaceError(res.status, String(json.error ?? ''), String(json.message ?? json.error ?? text))
  return json as T
}

const spacesKnownToExist = new Set<string>()

/** Makes the space if it isn't there yet, private to its owner (the personal policy). */
export async function ensureGarden(session: OAuthSession, key: GardenKey): Promise<string> {
  const space = spaceRef(session.did, key)
  if (spacesKnownToExist.has(space)) return space
  try {
    await call(session, 'com.atproto.space.getSpace', { space })
    spacesKnownToExist.add(space)
    return space
  } catch (e) {
    if (!(e instanceof SpaceError) || e.status >= 500 || e.code === 'ScopeMissingError' || e.status === 401) throw e
  }
  try {
    await call(session, 'com.atproto.space.createSpace', undefined, {
      spaceType: SPACE_TYPE, skey: key, policy: { $type: 'com.atproto.personalspace.policy' },
    })
  } catch (e) {
    if (!(e instanceof SpaceError && e.code === 'SpaceAlreadyExists')) throw e
  }
  spacesKnownToExist.add(space)
  return space
}

/** A note as a record in its garden. A draft's `site` is the garden itself; `publishedAt`, which the
 * lexicon requires, is when it was written. */
export function noteRecord(note: Note, space: string): Record<string, unknown> {
  const record: Record<string, unknown> = {
    $type: DOCUMENT,
    site: space,
    title: note.title,
    publishedAt: note.createdAt,
    updatedAt: note.updatedAt,
    content: note.content,
    textContent: contentText(note.content),
  }
  if (note.tags.length) record.tags = note.tags
  if (note.coverImage) record.coverImage = note.coverImage
  return record
}

const isBlobRef = (v: unknown): v is BlobRef => {
  const b = v as BlobRef | undefined
  return !!b && b.$type === 'blob' && typeof b.ref?.$link === 'string' && typeof b.mimeType === 'string' && typeof b.size === 'number'
}

/** Whether the session may upload images: its grant names a blob scope for them. */
export async function mayUploadImages(session: OAuthSession): Promise<boolean> {
  try {
    const { scope } = await session.getTokenInfo()
    return scope.split(' ').some((s) => s === 'blob:image/*' || s === 'blob:*/*' || s.startsWith('blob:image/'))
  } catch { return false }
}

/** Uploads a note's cover image. It stays private: a blob only a garden's record refers to is served only
 * through the garden (com.atproto.space.getBlob), to those who may read the garden. */
export async function uploadCover(session: OAuthSession, image: Blob): Promise<BlobRef> {
  const res = await session.fetchHandler('/xrpc/com.atproto.repo.uploadBlob', { method: 'POST', headers: { 'content-type': image.type }, body: image })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || !isBlobRef(json.blob)) throw new SpaceError(res.status, String(json.error ?? ''), String(json.message ?? json.error ?? 'upload failed'))
  return json.blob
}

/** A note's cover image, read from its garden. */
export async function readCover(session: OAuthSession, key: GardenKey, ref: BlobRef): Promise<Blob> {
  const params = new URLSearchParams({ space: spaceRef(session.did, key), repo: session.did, cid: ref.ref.$link })
  const res = await session.fetchHandler(`/xrpc/com.atproto.space.getBlob?${params}`, { method: 'GET' })
  if (!res.ok) throw new SpaceError(res.status, '', `cover image: ${res.status}`)
  return new Blob([await res.arrayBuffer()], { type: ref.mimeType })
}

export function recordNote(did: string, rkey: string, value: Record<string, unknown>, key: GardenKey, cid?: string): Note | null {
  const content = value.content as Content | undefined
  if (!content || content.$type !== 'pub.leaflet.content') return null
  const createdAt = String(value.publishedAt ?? value.updatedAt ?? new Date(0).toISOString())
  const updatedAt = String(value.updatedAt ?? createdAt)
  const note: Note = {
    key: `${did}/${rkey}`, did, rkey,
    title: typeof value.title === 'string' ? value.title : '',
    content,
    tags: Array.isArray(value.tags) ? value.tags.filter((t): t is string => typeof t === 'string') : [],
    createdAt, updatedAt,
    garden: key, syncedAt: updatedAt, inGarden: true,
    ...(cid ? { cid } : {}),
    ...(isBlobRef(value.coverImage) ? { coverImage: value.coverImage } : {}),
  }
  if (key === 'compost') note.compostedAt = updatedAt
  return note
}

/** Every note in one of the person's gardens. */
export async function listGarden(session: OAuthSession, key: GardenKey): Promise<Note[]> {
  const space = spaceRef(session.did, key)
  const notes: Note[] = []
  let cursor: string | undefined
  do {
    const page = await call<{ cursor?: string; records: { rkey?: string; uri?: string; cid?: string; collection?: string; value: Record<string, unknown> }[] }>(
      session, 'com.atproto.space.listRecords',
      { space, repo: session.did, collection: DOCUMENT, limit: '100', ...(cursor ? { cursor } : {}) })
    for (const r of page.records) {
      const rkey = r.rkey ?? r.uri?.split('/').pop()
      if (!rkey) continue
      const n = recordNote(session.did, rkey, r.value, key, r.cid)
      if (n) notes.push(n)
    }
    cursor = page.cursor
  } while (cursor)
  return notes
}

/** The garden's current version of one note, or null if it isn't there. */
export async function readFromGarden(session: OAuthSession, key: GardenKey, rkey: string): Promise<Note | null> {
  try {
    const r = await call<{ cid?: string; value: Record<string, unknown> }>(session, 'com.atproto.space.getRecord',
      { space: spaceRef(session.did, key), repo: session.did, collection: DOCUMENT, rkey })
    return recordNote(session.did, rkey, r.value, key, r.cid)
  } catch (e) {
    if (e instanceof SpaceError && (e.status === 400 || e.status === 404) && e.code !== 'ScopeMissingError') return null
    throw e
  }
}

/**
 * Writes a note into the garden it belongs to (the compost if composted), and removes it from the other one
 * if it was there. If the note changed in the garden since this browser last read it (its cid differs from
 * `note.cid`), nothing is written and ChangedElsewhere carries the garden's version. Space writes on this PDS
 * take no swapRecord, so the check is a read just before the write: an edit landing in between is not caught.
 */
export async function saveToGarden(session: OAuthSession, note: Note): Promise<{ garden: GardenKey; cid?: string; coverImage?: BlobRef }> {
  const key: GardenKey = note.compostedAt ? 'compost' : 'main'
  if (note.cover && !note.coverImage && await mayUploadImages(session)) note = { ...note, coverImage: await uploadCover(session, note.cover) }
  const space = await ensureGarden(session, key)
  if (note.cid && note.garden === key) {
    const now = await readFromGarden(session, key, note.rkey)
    if (now && now.cid && now.cid !== note.cid) throw new ChangedElsewhere(now)
  }
  const r = await call<{ cid?: string }>(session, 'com.atproto.space.putRecord', undefined, {
    space, repo: session.did, collection: DOCUMENT, rkey: note.rkey, validate: false, record: noteRecord(note, space),
  })
  if (note.garden && note.garden !== key) await removeFromGarden(session, note.rkey, note.garden)
  return { garden: key, cid: r.cid, ...(note.coverImage ? { coverImage: note.coverImage } : {}) }
}

export async function removeFromGarden(session: OAuthSession, rkey: string, key: GardenKey): Promise<void> {
  try {
    await call(session, 'com.atproto.space.deleteRecord', undefined, { space: spaceRef(session.did, key), repo: session.did, collection: DOCUMENT, rkey })
  } catch (e) {
    const recordWasAlreadyGone = e instanceof SpaceError && (e.status === 400 || e.status === 404)
    if (!recordWasAlreadyGone) throw e
  }
}

/** The garden record of the person's garden, or null if there is none yet. */
export async function readGardenRecord(session: OAuthSession): Promise<Record<string, unknown> | null> {
  try {
    const r = await call<{ value: Record<string, unknown> }>(session, 'com.atproto.space.getRecord',
      { space: spaceRef(session.did, 'main'), repo: session.did, collection: GARDEN_RECORD, rkey: 'self' })
    return r.value ?? null
  } catch (e) {
    if (e instanceof SpaceError && (e.status === 400 || e.status === 404) && e.code !== 'ScopeMissingError') return null
    throw e
  }
}

export class SettingsChangedElsewhere extends Error {
  constructor(public stored: SiteSettings) { super('changed elsewhere') }
}

/**
 * Writes the settings into the garden record, making the garden's space first if need be. If the stored settings
 * are no longer the ones this page `loaded`, nothing is written and SettingsChangedElsewhere carries them. As in
 * saveToGarden, the check is a read just before the write.
 */
export async function saveGardenSettings(session: OAuthSession, settings: SiteSettings, name: string, loaded: SiteSettings): Promise<void> {
  const space = await ensureGarden(session, 'main')
  const existing = await readGardenRecord(session)
  const stored = settingsOf(existing)
  if (!sameSettings(stored, loaded) && !sameSettings(stored, settings)) throw new SettingsChangedElsewhere(stored)
  await call(session, 'com.atproto.space.putRecord', undefined, { space, repo: session.did, collection: GARDEN_RECORD, rkey: 'self', record: gardenRecord(settings, name, existing) })
}
