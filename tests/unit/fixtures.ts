import type { Note } from '@/lib/store'

export const DID = 'did:plc:testtesttesttesttesttest'
export const uri = (rkey: string) => `at://${DID}/site.standard.document/${rkey}`

/** A note whose text links to another note by its AT address, as the editor writes it. */
export function noteLinking(rkey: string, title: string, target: string, linkText: string, extra: Partial<Note> = {}): Note {
  const plaintext = `See ${linkText} for more.`
  const byteStart = 4, byteEnd = 4 + new TextEncoder().encode(linkText).length
  return {
    key: `${DID}/${rkey}`, did: DID, rkey, title, tags: [],
    createdAt: '2026-12-10T00:00:00.000Z', updatedAt: '2026-12-10T00:00:00.000Z',
    content: {
      $type: 'pub.leaflet.content',
      pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [{ $type: 'pub.leaflet.pages.linearDocument#block', block: {
        $type: 'pub.leaflet.blocks.text', plaintext,
        facets: [{ index: { byteStart, byteEnd }, features: [{ $type: 'pub.leaflet.richtext.facet#atMention', atURI: uri(target) }] }],
      } }] }],
    } as Note['content'],
    ...extra,
  }
}
