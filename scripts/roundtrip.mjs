// Round trip: Leaflet content -> editor document -> Leaflet content, for every block and facet Garden maps,
// plus blocks it doesn't. Usage: node scripts/roundtrip.mjs [fixture.json ...]
// A fixture is a pub.leaflet.content object, or a record holding one under `content`, or a listRecords
// response. Known blocks must come back with the same text, the same formatting on every byte and every
// other field unchanged; facets may be split or merged differently. Unknown blocks must come back byte-exact.
import fs from 'node:fs'
import { contentToDoc, docToContent } from '../lib/leaflet.ts'

const enc = new TextEncoder()
// Key order means nothing in an AT Protocol record (DAG-CBOR sorts keys), so compare canonically.
const canon = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : p > q ? 1 : 0))) : x))
const KNOWN = new Set(['text', 'header', 'blockquote', 'code', 'horizontalRule', 'unorderedList', 'orderedList'].map((t) => 'pub.leaflet.blocks.' + t))

function perByte(plaintext = '', facets = []) {
  const n = enc.encode(plaintext).length
  const out = Array.from({ length: n }, () => new Set())
  for (const f of facets) for (let b = f.index.byteStart; b < Math.min(f.index.byteEnd, n); b++) for (const x of f.features) out[b].add(canon(x))
  return out.map((s) => [...s].sort().join('|'))
}

function norm(v) {
  if (Array.isArray(v)) return v.map(norm)
  if (v && typeof v === 'object') {
    const o = {}
    for (const k of Object.keys(v).sort()) {
      if (k === 'facets') o.facets = perByte(v.plaintext, v.facets)
      else o[k] = norm(v[k])
    }
    if ('plaintext' in v && !('facets' in v)) o.facets = perByte(v.plaintext, [])
    return Object.fromEntries(Object.entries(o).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)))
  }
  return v
}

function check(name, content) {
  const { doc, editable } = contentToDoc(content)
  if (!editable) return { name, skipped: 'first page not linear' }
  const back = docToContent(JSON.parse(JSON.stringify(doc)), content)
  const a = content.pages[0].blocks
  const b = back.pages[0].blocks
  const fails = []
  // A known block can turn into several (a quote with two paragraphs), never here; compare one for one.
  if (a.length !== b.length && !(a.length === 0 && b.length === 0)) fails.push(`block count ${a.length} -> ${b.length}`)
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const known = KNOWN.has(a[i]?.block?.$type) && doc.content[i].type !== 'leafletRaw'
    const same = known ? canon(norm(a[i])) === canon(norm(b[i])) : canon(a[i]) === canon(b[i])
    if (!same) fails.push(`block ${i} (${a[i]?.block?.$type}, ${known ? 'mapped' : 'kept raw'})\n  in:  ${JSON.stringify(a[i])}\n  out: ${JSON.stringify(b[i])}`)
  }
  const rest = canon(content.pages.slice(1)) === canon(back.pages.slice(1)) &&
    canon({ ...content, pages: 0 }) === canon({ ...back, pages: 0 })
  if (!rest) fails.push('fields outside the first page changed')
  const types = {}
  for (const blk of a) types[blk?.block?.$type] = (types[blk?.block?.$type] ?? 0) + 1
  const raw = doc.content.filter((n) => n.type === 'leafletRaw').length
  return { name, blocks: a.length, kept_raw: raw, types, fails }
}

const F = 'pub.leaflet.richtext.facet#'
const t = (plaintext, facets) => ({ $type: 'pub.leaflet.blocks.text', plaintext, ...(facets ? { facets } : {}) })
const W = (block, extra = {}) => ({ $type: 'pub.leaflet.pages.linearDocument#block', ...extra, block })
const fc = (s, e, ...features) => ({ index: { byteStart: s, byteEnd: e }, features })
const built = {
  $type: 'pub.leaflet.content',
  pages: [{
    $type: 'pub.leaflet.pages.linearDocument', id: 'p1',
    blocks: [
      W({ $type: 'pub.leaflet.blocks.header', level: 1, plaintext: 'Lichens 🍄 and friends' }),
      W(t('Bold, italic, underline, struck, code, marked, linked, noted.', [
        fc(0, 4, { $type: F + 'bold' }), fc(6, 12, { $type: F + 'italic' }), fc(14, 23, { $type: F + 'underline' }),
        fc(25, 31, { $type: F + 'strikethrough' }), fc(33, 37, { $type: F + 'code' }),
        fc(39, 45, { $type: F + 'highlight', color: { $type: 'pub.leaflet.theme.color#rgb', r: 255, g: 220, b: 0 } }),
        fc(47, 53, { $type: F + 'link', uri: 'https://example.com/' }),
        fc(55, 60, { $type: F + 'atMention', atURI: 'at://did:plc:example/site.standard.document/3n4bkkdmf4c2q' }),
      ]), { alignment: '#textAlignCenter' }),
      W(t('Overlap: 🌿 bold and italic over a two-byte é.', [fc(9, 22, { $type: F + 'bold' }), fc(14, 33, { $type: F + 'italic' }), fc(0, 7, { $type: F + 'didMention', did: 'did:plc:someone' })])),
      W({ ...t('A small line\nthat breaks.', [fc(2, 18, { $type: F + 'bold' })]), textSize: 'small' }),
      W({ $type: 'pub.leaflet.blocks.blockquote', plaintext: 'Quoted, with a footnote.', facets: [fc(0, 6, { $type: F + 'italic' })] }),
      W({ $type: 'pub.leaflet.blocks.code', plaintext: 'const a = 1\nconsole.log(a)', language: 'javascript', syntaxHighlightingTheme: 'github' }),
      W({ $type: 'pub.leaflet.blocks.horizontalRule' }),
      W({ $type: 'pub.leaflet.blocks.unorderedList', children: [
        { content: t('One', [fc(0, 3, { $type: F + 'bold' })]), children: [{ content: t('One, nested') }] },
        { content: t('Two'), orderedListChildren: { $type: 'pub.leaflet.blocks.orderedList', startIndex: 3, children: [{ content: t('Two, three') }] } },
      ] }),
      W({ $type: 'pub.leaflet.blocks.orderedList', startIndex: 5, children: [{ content: t('Five') }, { content: t('Six') }] }),
      W({ $type: 'pub.leaflet.blocks.unorderedList', children: [{ checked: true, content: t('A checked item, kept raw') }] }),
      W({ $type: 'pub.leaflet.blocks.header', level: 2, plaintext: 'Blocks Garden keeps as they are', facets: [fc(0, 6, { $type: F + 'italic' })] }),
      W({ $type: 'pub.leaflet.blocks.bskyPost', postRef: { uri: 'at://did:plc:x/app.bsky.feed.post/1', cid: 'bafy' } }),
      W({ $type: 'pub.leaflet.blocks.math', tex: 'e^{i\\pi}+1=0' }),
      W({ $type: 'pub.leaflet.blocks.someFutureBlock', plaintext: 'From a newer Leaflet', extra: [1, 2, 3] }),
    ],
  }, { $type: 'pub.leaflet.pages.canvas', blocks: [] }],
}

function contentsOf(file) {
  const v = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (Array.isArray(v.records)) return v.records.map((r) => [`${file} ${r.uri}`, r.value?.content ?? r.value]).filter(([, c]) => c?.pages)
  if (v.pages) return [[file, v]]
  if (v.content?.pages) return [[file, v.content]]
  if (v.value?.content?.pages) return [[file, v.value.content]]
  if (v.value?.pages) return [[file, v.value]] // pub.leaflet.document keeps its pages at the top
  return []
}

// The control: the comparison must see a dropped facet and a changed field.
{
  const blk = built.pages[0].blocks[1]
  const dropped = { ...blk, block: { ...blk.block, facets: blk.block.facets.slice(1) } }
  const moved = { ...blk, alignment: '#textAlignLeft' }
  if (JSON.stringify(norm(blk)) === JSON.stringify(norm(dropped)) || JSON.stringify(norm(blk)) === JSON.stringify(norm(moved))) {
    console.log('CONTROL FAILED: the comparison misses a change'); process.exit(2)
  }
  console.log('control: a dropped facet and a changed field are both caught')
}

const cases = [['built: every block and facet', built], ...process.argv.slice(2).flatMap(contentsOf)]
let bad = 0
for (const [name, c] of cases) {
  const r = check(name, c)
  if (r.fails?.length) bad++
  console.log(JSON.stringify({ ...r, fails: r.fails?.length ?? 0 }))
  for (const f of r.fails ?? []) console.log('  FAIL', f)
}
console.log(`${cases.length} document(s), ${bad} with differences`)
process.exit(bad ? 1 : 0)
