// A record key in AT Protocol's TID form: 53 bits of microseconds since the epoch and a 10-bit clock id,
// written in base32-sortable, 13 characters. A note gets its key when it is made, so a link to it stays
// valid when the note later moves to a PDS.
const ALPHABET = '234567abcdefghijklmnopqrstuvwxyz'
let last = 0
const clockId = Math.floor(Math.random() * 1024)

export function nextTid(): string {
  let now = Date.now() * 1000
  if (now <= last) now = last + 1
  last = now
  let n = (BigInt(now) << 10n) | BigInt(clockId)
  let out = ''
  for (let i = 0; i < 13; i++) {
    out = ALPHABET[Number(n & 31n)] + out
    n >>= 5n
  }
  return out
}

export const DOCUMENT = 'site.standard.document'

export function noteUri(did: string, rkey: string): string {
  return `at://${did}/${DOCUMENT}/${rkey}`
}

export function parseNoteUri(uri: string): { did: string; rkey: string } | null {
  const m = /^at:\/\/([^/]+)\/site\.standard\.document\/([^/?#]+)$/.exec(uri)
  return m ? { did: m[1], rkey: m[2] } : null
}
