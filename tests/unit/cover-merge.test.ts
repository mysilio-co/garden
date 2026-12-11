// A note's cover image through a sync. Bug: a cover kept only in this browser (the session could not upload
// it, so the note has no coverImage) was dropped whenever the garden's newer version of the note came in, as
// after an edit on another device. The browser's cover stays unless the garden's version names a cover of its own.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mergeNotes } from '@/lib/sync'
import { emptyContent } from '@/lib/leaflet'
import type { BlobRef, Note } from '@/lib/store'

const DID = 'did:plc:covermergecovermergecove'
const note = (o: Partial<Note>): Note => ({
  key: `${DID}/3kcovermerge2`, did: DID, rkey: '3kcovermerge2', title: 'Fern', content: emptyContent(), tags: [],
  createdAt: '2026-12-11T09:00:00.000Z', updatedAt: '2026-12-11T10:00:00.000Z', garden: 'main', inGarden: true, ...o,
})
const ref = (cid: string): BlobRef => ({ $type: 'blob', ref: { $link: cid }, mimeType: 'image/png', size: 10 })
const image = new Blob(['png'], { type: 'image/png' })
const merged = (local: Note, remote: Note) => mergeNotes([local], [remote], null).notes.find((n) => n.key === local.key)!

test("a cover kept only in this browser stays when the garden's newer version, with no cover, comes in", () => {
  const local = note({ cover: image, syncedAt: '2026-12-11T10:00:00.000Z' })
  const remote = note({ updatedAt: '2026-12-11T11:00:00.000Z', syncedAt: '2026-12-11T11:00:00.000Z' })
  const m = merged(local, remote)
  assert.equal(m.updatedAt, remote.updatedAt, "the garden's version is taken")
  assert.equal(m.cover, image, 'the cover was dropped')
})

test("an uploaded cover stays while the garden's version names the same image", () => {
  const local = note({ cover: image, coverImage: ref('bafkreisame'), syncedAt: '2026-12-11T10:00:00.000Z' })
  const remote = note({ updatedAt: '2026-12-11T11:00:00.000Z', coverImage: ref('bafkreisame') })
  assert.equal(merged(local, remote).cover, image)
})

test("the garden's own cover wins over this browser's", () => {
  for (const mine of [ref('bafkreimine'), undefined]) {
    const local = note({ cover: image, ...(mine ? { coverImage: mine } : {}), syncedAt: '2026-12-11T10:00:00.000Z' })
    const remote = note({ updatedAt: '2026-12-11T11:00:00.000Z', coverImage: ref('bafkreitheirs') })
    const m = merged(local, remote)
    assert.equal(m.cover, undefined, "this browser's image is kept over the garden's")
    assert.equal(m.coverImage?.ref.$link, 'bafkreitheirs')
  }
})
