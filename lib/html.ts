// Leaflet content as HTML, for a publication's static site. Every block Garden's editor knows is drawn as
// its HTML element, with its text's formatting. A block Garden doesn't know is drawn as its plain text in a
// paragraph, so its words are never lost. A link to another note becomes a link to that note's page when
// the site has one, and plain words otherwise. Nothing here runs a script on the page it writes.
import type { JSONContent } from '@tiptap/core'
import { blockToNode, plainOf, type Content, type Json, type Obj } from './leaflet'

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

/** Where a link to a note (by its AT address) goes on the site, or null to leave the words unlinked. */
export type NoteHref = (atUri: string) => string | null

// Only web and mail addresses become links; anything else (javascript:, data:) stays as words.
const safeHref = (href: string) => (/^(https?:|mailto:)/i.test(href.trim()) ? href.trim() : null)

function inline(nodes: JSONContent[] | undefined, noteHref: NoteHref): string {
  let out = ''
  for (const n of nodes ?? []) {
    if (n.type === 'hardBreak') { out += '<br>'; continue }
    if (n.type !== 'text') continue
    let h = escapeHtml(n.text ?? '')
    const marks = n.marks ?? []
    for (const m of marks) {
      if (m.type === 'bold') h = `<strong>${h}</strong>`
      else if (m.type === 'italic') h = `<em>${h}</em>`
      else if (m.type === 'underline') h = `<u>${h}</u>`
      else if (m.type === 'strike') h = `<s>${h}</s>`
      else if (m.type === 'code') h = `<code>${h}</code>`
      else if (m.type === 'highlight') h = `<mark>${h}</mark>`
    }
    const note = marks.find((m) => m.type === 'noteLink')
    const link = marks.find((m) => m.type === 'link')
    const href = note ? noteHref(String(note.attrs?.atURI ?? '')) : link ? safeHref(String(link.attrs?.href ?? '')) : null
    if (href) h = `<a href="${escapeHtml(href)}"${link && !note ? ' rel="nofollow noopener"' : ''}>${h}</a>`
    out += h
  }
  return out
}

function nodeToHtml(n: JSONContent, noteHref: NoteHref): string {
  const kids = (n.content ?? []).map((c) => nodeToHtml(c, noteHref)).join('')
  switch (n.type) {
    case 'paragraph': return `<p>${inline(n.content, noteHref)}</p>`
    case 'heading': {
      // The page's title is its h1, so a note's headers start at h2.
      const level = Math.min(6, Math.max(2, Number(n.attrs?.level ?? 1) + 1))
      return `<h${level}>${inline(n.content, noteHref)}</h${level}>`
    }
    case 'blockquote': return `<blockquote>${kids}</blockquote>`
    case 'codeBlock': return `<pre><code>${escapeHtml((n.content ?? []).map((t) => t.text ?? '').join(''))}</code></pre>`
    case 'horizontalRule': return '<hr>'
    case 'bulletList': return `<ul>${kids}</ul>`
    case 'orderedList': {
      const start = Number(n.attrs?.start ?? 1)
      return `<ol${start !== 1 ? ` start="${start}"` : ''}>${kids}</ol>`
    }
    case 'listItem': return `<li>${kids}</li>`
    case 'leafletRaw': {
      let text = ''
      try { text = plainOf(JSON.parse(String(n.attrs?.json)) as Json) } catch {}
      return text.trim() ? `<p class="unrendered">${escapeHtml(text)}</p>` : ''
    }
    default: return kids
  }
}

const LEAFLET_BLOCK = 'pub.leaflet.blocks.'
// Page HTML that Leaflet draws only inside a sandboxed frame. A static site with no scripts leaves it out.
const LEFT_OUT = new Set(['html', 'iframe'].map((t) => LEAFLET_BLOCK + t))

/** A note's Leaflet content as HTML: its first page's blocks, in order. Everything after a members-only
 * delimiter is for members, so a public site stops there. */
export function contentToHtml(content: Content, noteHref: NoteHref): string {
  const page = content.pages?.[0] as Obj | undefined
  const blocks = Array.isArray(page?.blocks) ? (page!.blocks as Obj[]) : []
  const out: string[] = []
  for (const b of blocks) {
    const type = String((b.block as Obj | undefined)?.$type ?? '')
    if (type === LEAFLET_BLOCK + 'membersOnlyDelimiter') break
    if (LEFT_OUT.has(type)) continue
    out.push(nodeToHtml(blockToNode(b), noteHref))
  }
  return out.filter(Boolean).join('\n')
}
