// Leaflet content (pub.leaflet.content) to and from the editor's document (ProseMirror JSON), both ways.
//
// Every Leaflet block Garden knows maps to one editor node, and every text facet to marks. Fields Garden
// doesn't edit ride along in a `leaflet` attribute and are written back unchanged. A block Garden doesn't
// know becomes a `leafletRaw` node: shown as plain text, never edited, and written back exactly as read.
import type { JSONContent } from '@tiptap/core'

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json }
export type Obj = { [k: string]: Json }

export interface Facet {
  index: { byteStart: number; byteEnd: number }
  features: Obj[]
  [k: string]: Json
}
export interface Content {
  $type: 'pub.leaflet.content'
  pages: Obj[]
  [k: string]: Json
}

const B = 'pub.leaflet.blocks.'
const F = 'pub.leaflet.richtext.facet#'
const WRAPPER = 'pub.leaflet.pages.linearDocument#block'
const LINEAR = 'pub.leaflet.pages.linearDocument'

export function emptyContent(): Content {
  return { $type: 'pub.leaflet.content', pages: [{ $type: LINEAR, blocks: [] }] }
}

// ---------- text and facets ----------

const enc = new TextEncoder()

type Mark = { type: string; attrs?: Record<string, unknown> }

function featureToMark(f: Obj): Mark | null {
  switch (f.$type) {
    case F + 'bold': return { type: 'bold' }
    case F + 'italic': return { type: 'italic' }
    case F + 'underline': return { type: 'underline' }
    case F + 'strikethrough': return { type: 'strike' }
    case F + 'code': return { type: 'code' }
    case F + 'highlight': return { type: 'highlight', attrs: { leaflet: JSON.stringify(f) } }
    case F + 'link':
      return Object.keys(f).length === 2 && typeof f.uri === 'string' ? { type: 'link', attrs: { href: f.uri } } : null
    case F + 'atMention':
      return typeof f.atURI === 'string' && Object.keys(f).every((k) => k === '$type' || k === 'atURI' || k === 'href')
        ? { type: 'noteLink', attrs: { atURI: f.atURI, href: typeof f.href === 'string' ? f.href : null } }
        : null
    default: return null
  }
}

function markToFeatures(m: Mark): Obj[] {
  const a = (m.attrs ?? {}) as Record<string, unknown>
  switch (m.type) {
    case 'bold': return [{ $type: F + 'bold' }]
    case 'italic': return [{ $type: F + 'italic' }]
    case 'underline': return [{ $type: F + 'underline' }]
    case 'strike': return [{ $type: F + 'strikethrough' }]
    case 'code': return [{ $type: F + 'code' }]
    case 'highlight':
      return [a.leaflet ? (JSON.parse(String(a.leaflet)) as Obj) : { $type: F + 'highlight' }]
    case 'link': return [{ $type: F + 'link', uri: String(a.href ?? '') }]
    case 'noteLink': {
      const f: Obj = { $type: F + 'atMention', atURI: String(a.atURI) }
      if (a.href) f.href = String(a.href)
      return [f]
    }
    case 'facetRaw': return JSON.parse(String(a.features)) as Obj[]
    default: return []
  }
}

/** Plain text plus facets to the inline content of one editor block. */
export function textToInline(plaintext: string, facets: Facet[] | undefined): JSONContent[] {
  const bytes = enc.encode(plaintext)
  // Map every byte offset that starts a character to its string index.
  const byteToIdx = new Map<number, number>()
  let b = 0
  let i = 0
  for (const ch of plaintext) {
    byteToIdx.set(b, i)
    b += enc.encode(ch).length
    i += ch.length
  }
  byteToIdx.set(bytes.length, plaintext.length)
  const cuts = new Set<number>([0, bytes.length])
  for (const f of facets ?? []) {
    for (const v of [f.index.byteStart, f.index.byteEnd]) if (byteToIdx.has(v)) cuts.add(v)
  }
  const sorted = [...cuts].sort((x, y) => x - y)
  const out: JSONContent[] = []
  for (let k = 0; k < sorted.length - 1; k++) {
    const s = sorted[k]
    const e = sorted[k + 1]
    const text = plaintext.slice(byteToIdx.get(s), byteToIdx.get(e))
    if (!text) continue
    const marks: Mark[] = []
    const raw: Obj[] = []
    for (const f of facets ?? []) {
      if (f.index.byteStart <= s && f.index.byteEnd >= e) {
        for (const feat of f.features) {
          const m = featureToMark(feat)
          if (m) {
            if (!marks.some((x) => x.type === m.type)) marks.push(m)
          } else raw.push(feat)
        }
      }
    }
    if (raw.length) marks.push({ type: 'facetRaw', attrs: { features: JSON.stringify(raw) } })
    const parts = text.split('\n')
    parts.forEach((p, n) => {
      if (n > 0) out.push(marks.length ? { type: 'hardBreak', marks } : { type: 'hardBreak' })
      if (p) out.push(marks.length ? { type: 'text', text: p, marks } : { type: 'text', text: p })
    })
  }
  return out
}

/** The inline content of one editor block to plain text plus facets. */
export function inlineToText(content: JSONContent[] | undefined): { plaintext: string; facets: Facet[] } {
  let plaintext = ''
  let pos = 0
  const runs: { s: number; e: number; key: string; features: Obj[] }[] = []
  for (const n of content ?? []) {
    const text = n.type === 'hardBreak' ? '\n' : n.type === 'text' ? n.text ?? '' : ''
    if (!text) continue
    const len = enc.encode(text).length
    const features = (n.marks ?? []).flatMap((m) => markToFeatures(m as Mark))
    const key = JSON.stringify(features)
    const last = runs[runs.length - 1]
    if (last && last.e === pos && last.key === key) last.e = pos + len
    else runs.push({ s: pos, e: pos + len, key, features })
    plaintext += text
    pos += len
  }
  const facets: Facet[] = runs
    .filter((r) => r.features.length)
    .map((r) => ({ index: { byteStart: r.s, byteEnd: r.e }, features: r.features }))
  return { plaintext, facets }
}

// ---------- blocks ----------

function omit(o: Obj, keys: string[]): Obj {
  const out: Obj = {}
  for (const [k, v] of Object.entries(o)) if (!keys.includes(k)) out[k] = v
  return out
}

/** Every plaintext string inside a block, for showing a block Garden doesn't know. */
export function plainOf(v: Json): string {
  if (Array.isArray(v)) return v.map(plainOf).filter(Boolean).join('\n')
  if (v && typeof v === 'object') {
    const own = typeof v.plaintext === 'string' ? [v.plaintext] : []
    const rest = Object.entries(v).filter(([k]) => k !== 'plaintext').map(([, x]) => plainOf(x))
    return [...own, ...rest].filter(Boolean).join('\n')
  }
  return ''
}

// Leaflet's own writers differ on whether an empty `facets` or `children` list is written at all. Garden
// writes them (as leaflet.pub does today) unless the record it read left them out.
function absent(o: Obj, keys: string[]): Json[] {
  return keys.filter((k) => !(k in o))
}
function takeAbsent(o: Obj): string[] {
  const a = Array.isArray(o.__absent) ? (o.__absent as string[]) : []
  delete o.__absent
  return a
}

function raw(wrapper: Obj): JSONContent {
  return { type: 'leafletRaw', attrs: { json: JSON.stringify(wrapper) } }
}

function listToNode(list: Obj, ordered: boolean): JSONContent | null {
  const items = Array.isArray(list.children) ? (list.children as Obj[]) : []
  const nodes: JSONContent[] = []
  for (const it of items) {
    const c = it.content as Obj | undefined
    if (!c || c.$type !== B + 'text' || 'checked' in it) return null
    const kids: JSONContent[] = [
      { type: 'paragraph', attrs: { leaflet: JSON.stringify({ ...omit(c, ['plaintext', 'facets']), __absent: absent(c, ['facets']) }) },
        content: textToInline(String(c.plaintext ?? ''), c.facets as unknown as Facet[]) },
    ]
    const nestedKey = ordered ? 'unorderedListChildren' : 'orderedListChildren'
    if (Array.isArray(it.children) && it.children.length) {
      const sub = listToNode({ children: it.children }, ordered)
      if (!sub) return null
      kids.push(sub)
    } else if (it[nestedKey] && typeof it[nestedKey] === 'object') {
      const sub = listToNode(it[nestedKey] as Obj, !ordered)
      if (!sub) return null
      sub.attrs = { ...sub.attrs, leaflet: JSON.stringify(omit(it[nestedKey] as Obj, ['children', 'startIndex'])) }
      kids.push(sub)
    }
    nodes.push({ type: 'listItem', attrs: { leaflet: JSON.stringify({ ...omit(it, ['content', 'children', nestedKey]), __absent: absent(it, ['children']) }) }, content: kids })
  }
  const node: JSONContent = { type: ordered ? 'orderedList' : 'bulletList', content: nodes }
  if (ordered) node.attrs = { start: typeof list.startIndex === 'number' ? list.startIndex : 1 }
  return node
}

export function blockToNode(wrapper: Obj): JSONContent {
  const block = wrapper.block as Obj | undefined
  if (!block || typeof block !== 'object') return raw(wrapper)
  const keep = (mapped: string[]) =>
    JSON.stringify({ wrapper: omit(wrapper, ['block']), block: { ...omit(block, mapped), __absent: absent(block, ['facets']), ...('startIndex' in block ? { __start: true } : {}) } })
  const facets = block.facets as unknown as Facet[] | undefined
  switch (block.$type) {
    case B + 'text':
      return { type: 'paragraph', attrs: { leaflet: keep(['plaintext', 'facets']) },
        content: textToInline(String(block.plaintext ?? ''), facets) }
    case B + 'header': {
      const level = typeof block.level === 'number' && block.level >= 1 && block.level <= 6 ? block.level : null
      if (!level) return raw(wrapper)
      return { type: 'heading', attrs: { level, leaflet: keep(['plaintext', 'facets', 'level']) },
        content: textToInline(String(block.plaintext ?? ''), facets) }
    }
    case B + 'blockquote':
      return { type: 'blockquote', attrs: { leaflet: keep(['plaintext', 'facets']) },
        content: [{ type: 'paragraph', content: textToInline(String(block.plaintext ?? ''), facets) }] }
    case B + 'code': {
      const text = String(block.plaintext ?? '')
      return { type: 'codeBlock', attrs: { language: typeof block.language === 'string' ? block.language : null,
        leaflet: keep(['plaintext', 'language']) }, content: text ? [{ type: 'text', text }] : [] }
    }
    case B + 'horizontalRule':
      return { type: 'horizontalRule', attrs: { leaflet: keep([]) } }
    case B + 'unorderedList':
    case B + 'orderedList': {
      const node = listToNode(block, block.$type === B + 'orderedList')
      if (!node) return raw(wrapper)
      node.attrs = { ...node.attrs, leaflet: keep(['children', 'startIndex']) }
      return node
    }
    default:
      return raw(wrapper)
  }
}

function kept(attrs: Record<string, unknown> | undefined): { wrapper: Obj; block: Obj } {
  const s = attrs?.leaflet
  if (typeof s === 'string') {
    try {
      const v = JSON.parse(s)
      if (v && typeof v === 'object' && 'wrapper' in v) return v
    } catch {}
  }
  return { wrapper: { $type: WRAPPER }, block: {} }
}

function wrap(node: JSONContent, type: string, fields: Obj): Obj {
  const k = kept(node.attrs)
  const extra = { ...k.block }
  const gone = takeAbsent(extra)
  delete extra.__start
  const block: Obj = { $type: type, ...extra, ...fields }
  for (const key of gone) if (Array.isArray(block[key]) && (block[key] as Json[]).length === 0) delete block[key]
  return { ...k.wrapper, block }
}

function listItemsOf(node: JSONContent): Obj[] {
  const ordered = node.type === 'orderedList'
  return (node.content ?? []).map((li) => {
    let extra: Obj = {}
    try { extra = li.attrs?.leaflet ? JSON.parse(String(li.attrs.leaflet)) : {} } catch {}
    const paras = (li.content ?? []).filter((c) => c.type === 'paragraph')
    const inline: JSONContent[] = []
    paras.forEach((p, n) => {
      if (n > 0) inline.push({ type: 'hardBreak' })
      inline.push(...(p.content ?? []))
    })
    let textExtra: Obj = {}
    try { textExtra = paras[0]?.attrs?.leaflet ? JSON.parse(String(paras[0].attrs.leaflet)) : {} } catch {}
    const { plaintext, facets } = inlineToText(inline)
    const textGone = takeAbsent(textExtra)
    const itemGone = takeAbsent(extra)
    const content: Obj = { $type: B + 'text', ...textExtra, plaintext }
    if (facets.length || !textGone.includes('facets')) content.facets = facets as unknown as Json
    const item: Obj = { ...extra, content }
    const sub = (li.content ?? []).find((c) => c.type === 'bulletList' || c.type === 'orderedList')
    if (sub) {
      const subOrdered = sub.type === 'orderedList'
      if (subOrdered === ordered) item.children = listItemsOf(sub) as unknown as Json
      else {
        let subExtra: Obj = {}
        try { subExtra = sub.attrs?.leaflet ? JSON.parse(String(sub.attrs.leaflet)) : {} } catch {}
        const nested: Obj = { $type: B + (subOrdered ? 'orderedList' : 'unorderedList'), ...subExtra,
          children: listItemsOf(sub) as unknown as Json }
        if (subOrdered && sub.attrs?.start && sub.attrs.start !== 1) nested.startIndex = Number(sub.attrs.start)
        item[subOrdered ? 'orderedListChildren' : 'unorderedListChildren'] = nested
      }
    } else if (!itemGone.includes('children')) item.children = []
    return item
  })
}

export function nodeToBlocks(node: JSONContent): Obj[] {
  switch (node.type) {
    case 'paragraph': {
      const { plaintext, facets } = inlineToText(node.content)
      const f: Obj = { plaintext }
      f.facets = facets as unknown as Json
      return [wrap(node, B + 'text', f)]
    }
    case 'heading': {
      const { plaintext, facets } = inlineToText(node.content)
      const f: Obj = { level: Number(node.attrs?.level ?? 1), plaintext }
      f.facets = facets as unknown as Json
      return [wrap(node, B + 'header', f)]
    }
    case 'blockquote':
      // A Leaflet quote holds one run of text, so each paragraph in an editor quote is its own quote block.
      return (node.content ?? []).flatMap((p, n) => {
        const { plaintext, facets } = inlineToText(p.content)
        const f: Obj = { plaintext }
        f.facets = facets as unknown as Json
        return [wrap(n === 0 ? node : { ...node, attrs: {} }, B + 'blockquote', f)]
      })
    case 'codeBlock': {
      const f: Obj = { plaintext: (node.content ?? []).map((t) => t.text ?? '').join('') }
      if (node.attrs?.language) f.language = String(node.attrs.language)
      return [wrap(node, B + 'code', f)]
    }
    case 'horizontalRule':
      return [wrap(node, B + 'horizontalRule', {})]
    case 'bulletList':
    case 'orderedList': {
      const f: Obj = { children: listItemsOf(node) as unknown as Json }
      const start = Number(node.attrs?.start ?? 1)
      if (node.type === 'orderedList' && (start !== 1 || kept(node.attrs).block.__start)) f.startIndex = start
      return [wrap(node, B + (node.type === 'orderedList' ? 'orderedList' : 'unorderedList'), f)]
    }
    case 'leafletRaw':
      return [JSON.parse(String(node.attrs?.json)) as Obj]
    default:
      return []
  }
}

// ---------- documents ----------

/** The first page, when it is a linear document, is what the editor shows. Other pages are kept as they are. */
export function contentToDoc(content: Content): { doc: JSONContent; editable: boolean } {
  const page = content.pages?.[0]
  if (!page || page.$type !== LINEAR || !Array.isArray(page.blocks)) {
    return { doc: { type: 'doc', content: [{ type: 'leafletRaw', attrs: { json: JSON.stringify(page ?? {}) } }] }, editable: false }
  }
  const nodes = (page.blocks as Obj[]).map(blockToNode)
  return { doc: { type: 'doc', content: nodes.length ? nodes : [{ type: 'paragraph' }] }, editable: true }
}

export function docToContent(doc: JSONContent, previous: Content): Content {
  const blocks = (doc.content ?? []).flatMap(nodeToBlocks)
  // An empty editor holds one empty paragraph; store that as no blocks.
  const trimmed = blocks.length === 1 && (blocks[0].block as Obj)?.$type === B + 'text' &&
    (blocks[0].block as Obj).plaintext === '' ? [] : blocks
  const first = previous.pages?.[0] ?? { $type: LINEAR }
  return { ...previous, pages: [{ ...(first as Obj), blocks: trimmed as unknown as Json }, ...(previous.pages ?? []).slice(1)] }
}

// ---------- links ----------

/** Every AT address a note's content points at with an atMention facet, anywhere in it. */
export function linkTargets(v: Json, out: Set<string> = new Set()): Set<string> {
  if (Array.isArray(v)) v.forEach((x) => linkTargets(x, out))
  else if (v && typeof v === 'object') {
    if (v.$type === F + 'atMention' && typeof v.atURI === 'string') out.add(v.atURI)
    for (const x of Object.values(v)) linkTargets(x, out)
  }
  return out
}

/** The plain text of a note, for search and for the note list. */
export function contentText(content: Content): string {
  return plainOf(content.pages as unknown as Json)
}
