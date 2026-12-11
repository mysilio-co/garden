// Notes kept in this browser (IndexedDB), one set per signed-in DID. Nothing here is sent anywhere.
import { emptyContent, type Content } from './leaflet'
import { nextTid } from './tid'

export interface Note {
  key: string // `${did}/${rkey}`
  did: string
  rkey: string
  title: string
  content: Content
  tags: string[]
  createdAt: string
  updatedAt: string
  compostedAt?: string // set when the note is in the compost
  publishedAt?: string // first published to the person's PDS
  publishedSite?: string
  publishedUpdatedAt?: string // updatedAt of the version last published
  publishedPath?: string // the post's address in its publication, set at first publish and kept after renames
  garden?: 'main' | 'compost' // the garden space this note was last written to
  syncedAt?: string // updatedAt of the version last written to the garden
  cid?: string // the garden's version of this note as this browser last saw it
  inGarden?: boolean // belongs in the garden: written there, or made while the garden was on. Notes kept in the browser before stay there until the person moves them
  cover?: Blob // the note's cover image, kept in this browser
  coverImage?: BlobRef // the cover as the garden holds it: the record's coverImage, once uploaded
}

/** A blob as a record refers to it. */
export interface BlobRef { $type: 'blob'; ref: { $link: string }; mimeType: string; size: number }

const DB = 'mysilio-garden'
const STORE = 'notes'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => {
      const s = req.result.createObjectStore(STORE, { keyPath: 'key' })
      s.createIndex('did', 'did')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode)
        const req = run(t.objectStore(STORE))
        t.oncomplete = () => { db.close(); resolve(req.result) }
        t.onerror = () => { db.close(); reject(t.error) }
      }),
  )
}

export function listNotes(did: string): Promise<Note[]> {
  return tx('readonly', (s) => s.index('did').getAll(did) as IDBRequest<Note[]>)
}

export function putNote(note: Note): Promise<IDBValidKey> {
  return tx('readwrite', (s) => s.put(note))
}

export function putNotes(notes: Note[]): Promise<void> {
  return open().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const t = db.transaction(STORE, 'readwrite')
        const s = t.objectStore(STORE)
        for (const n of notes) s.put(n)
        t.oncomplete = () => { db.close(); resolve() }
        t.onerror = () => { db.close(); reject(t.error) }
      }),
  )
}

export function deleteNote(key: string): Promise<undefined> {
  return tx('readwrite', (s) => s.delete(key) as IDBRequest<undefined>)
}

export function newNote(did: string, title: string): Note {
  const rkey = nextTid()
  const now = new Date().toISOString()
  return { key: `${did}/${rkey}`, did, rkey, title, content: emptyContent(), tags: [], createdAt: now, updatedAt: now }
}
