// Links between notes, both ways. A link is Leaflet's atMention facet holding the target's AT address, so
// backlinks are read from the notes themselves and can't drift from them.
import type { JSONContent } from '@tiptap/core'
import { contentText, contentToDoc, docToContent, linkTargets, type Content, type Json } from './leaflet'
import type { Note } from './store'
import { noteUri } from './tid'

export function uriOf(n: Note): string {
  return noteUri(n.did, n.rkey)
}

/** For each note's address, the live notes that link to it. */
export function backlinkIndex(notes: Note[]): Map<string, Note[]> {
  const idx = new Map<string, Note[]>()
  for (const n of notes) {
    if (n.compostedAt) continue
    for (const t of linkTargets(n.content as unknown as Json)) {
      if (t === uriOf(n)) continue
      const list = idx.get(t) ?? []
      list.push(n)
      idx.set(t, list)
    }
  }
  return idx
}

// A typed [[title]] link, as the legacy app read them from a note's text; one block's text at a time.
const CONCEPT = /\[\[([^\[\]\n]*)\]\]/g

/** The titles a note links to by [[title]], each once, in the order they first appear. */
export function conceptNames(n: Note): string[] {
  return [...new Set([...contentText(n.content).matchAll(CONCEPT)].map((m) => m[1]))]
}

export function outgoing(n: Note): string[] {
  return [...linkTargets(n.content as unknown as Json)]
}

/** When a note is renamed, link text that read exactly as its old title follows the new one. */
export function renameLinkText(content: Content, atURI: string, oldTitle: string, newTitle: string): Content | null {
  const { doc, editable } = contentToDoc(content)
  if (!editable) return null
  let changed = false
  const walk = (n: JSONContent): JSONContent => {
    if (n.type === 'text' && n.text === oldTitle && n.marks?.some((m) => m.type === 'noteLink' && m.attrs?.atURI === atURI)) {
      changed = true
      return { ...n, text: newTitle }
    }
    return n.content ? { ...n, content: n.content.map(walk) } : n
  }
  const next = walk(doc)
  return changed ? docToContent(next, content) : null
}

/** The text of the first block in `n` that links to `uri`, cut to about a line, for "Linked from". */
export function linkContext(n: Note, uri: string): string | null {
  let found: string | null = null
  const walk = (v: Json): void => {
    if (found !== null) return
    if (Array.isArray(v)) { v.forEach(walk); return }
    if (v && typeof v === 'object') {
      const facets = v.facets
      if (typeof v.plaintext === 'string' && Array.isArray(facets) &&
        facets.some((f) => f && typeof f === 'object' && !Array.isArray(f) && Array.isArray(f.features) &&
          f.features.some((x) => x && typeof x === 'object' && !Array.isArray(x) && x.atURI === uri))) {
        found = v.plaintext
        return
      }
      Object.values(v).forEach(walk)
    }
  }
  walk(n.content as unknown as Json)
  if (found === null) return null
  const s = (found as string).replace(/\s+/g, ' ').trim()
  return s.length > 160 ? s.slice(0, 157) + '...' : s
}
