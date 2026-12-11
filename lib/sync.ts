// Merging the browser's copy of the notes with the person's garden on their PDS. Pure: it decides, and the
// caller reads and writes.
import { contentText } from './leaflet'
import type { Note } from './store'

/** What the public repo says about a published note, by record key. */
export interface PublishedState { publishedAt: string; site: string; path?: string }

export interface Merge {
  notes: Note[] // the notes to show and keep in the browser
  push: Note[] // notes to write to the garden: new here, or changed here since they were last written
  dropped: Note[] // notes the garden no longer has and this browser hasn't changed since: removed elsewhere
  clashes: { mine: Note; theirs: Note }[] // changed both here and in the garden: keep theirs, and mine as a copy
  held: Note[] // kept only in this browser from before the garden: they move only when the person says so
}

const changedHere = (n: Note) => !n.syncedAt || n.updatedAt > n.syncedAt

/**
 * Each note once. A note only in the browser goes to the garden, unless it was written there before and not
 * changed here since, in which case it was removed elsewhere and goes here too. A note only in the garden comes
 * to the browser. A note in both: the newer `updatedAt` wins. `published`, when known, sets each note's
 * published state; when it is null (the public repo couldn't be read) the browser's state stays.
 */
export function mergeNotes(local: Note[], remote: Note[], published: Map<string, PublishedState> | null): Merge {
  const byRkey = new Map(remote.map((n) => [n.rkey, n]))
  const notes: Note[] = []
  const push: Note[] = []
  const dropped: Note[] = []
  const clashes: { mine: Note; theirs: Note }[] = []
  const held: Note[] = []
  const seen = new Set<string>()

  for (const l of local) {
    seen.add(l.rkey)
    const r = byRkey.get(l.rkey)
    if (!r) {
      if (l.syncedAt && !changedHere(l)) { dropped.push(l); continue }
      notes.push(l)
      if (!l.inGarden && !l.syncedAt) { if (l.title.trim() || hasText(l)) held.push(l); continue }
      if (l.title.trim() || l.syncedAt || hasText(l)) push.push(l)
      continue
    }
    if (l.cid && r.cid && r.cid !== l.cid && changedHere(l)) { notes.push(keepLocal(r, l)); clashes.push({ mine: l, theirs: r }) }
    else if (r.updatedAt > l.updatedAt) notes.push(keepLocal(r, l))
    else if (l.updatedAt > r.updatedAt || l.garden !== r.garden) { notes.push(l); push.push(l) }
    else notes.push({ ...l, syncedAt: r.updatedAt, garden: r.garden, ...(r.cid ? { cid: r.cid } : {}) })
  }
  for (const r of remote) if (!seen.has(r.rkey)) notes.push(r)

  if (published) {
    for (let i = 0; i < notes.length; i++) {
      const p = published.get(notes[i].rkey)
      const { publishedAt: _a, publishedSite: _s, publishedPath: _p, publishedUpdatedAt: _u, ...rest } = notes[i]
      notes[i] = p
        ? { ...rest, publishedAt: p.publishedAt, publishedSite: p.site, ...(p.path ? { publishedPath: p.path } : {}), publishedUpdatedAt: notes[i].publishedUpdatedAt ?? notes[i].updatedAt }
        : notes[i].publishedPath ? { ...rest, publishedPath: notes[i].publishedPath } : rest
    }
  }
  return { notes, push, dropped, clashes, held }
}

// The garden's version, with what only this browser knows about the note kept.
function keepLocal(r: Note, l: Note): Note {
  const { publishedAt, publishedSite, publishedPath, publishedUpdatedAt } = l
  // The cover image this browser holds: one uploaded, while the garden's version names it; one kept only here,
  // until the garden's version names a cover of its own.
  const cover = l.cover && (l.coverImage ? r.coverImage?.ref.$link === l.coverImage.ref.$link : !r.coverImage) ? { cover: l.cover } : {}
  return { ...r, ...cover, ...(publishedAt ? { publishedAt, publishedSite, publishedUpdatedAt } : {}), ...(publishedPath ? { publishedPath } : {}) }
}

const hasText = (n: Note) => contentText(n.content).trim() !== ''
