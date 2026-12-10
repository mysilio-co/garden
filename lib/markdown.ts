// Notes as markdown files that Obsidian and lichen.wiki can open: links between notes as [[Title]],
// tags in the frontmatter. Formatting Markdown has no plain form for (underline) is written as HTML,
// which Obsidian shows; a Leaflet block with no markdown form is written as its plain text.
import type { JSONContent } from '@tiptap/core'
import { blockToNode, plainOf, type Json, type Obj } from './leaflet'
import type { Note } from './store'

const esc = (s: string) => s.replace(/([\\`*_[\]~=<>])/g, '\\$1')

function inline(nodes: JSONContent[] | undefined, titleOf: (uri: string) => string | null): string {
  let out = ''
  for (const n of nodes ?? []) {
    if (n.type === 'hardBreak') { out += '  \n'; continue }
    if (n.type !== 'text') continue
    const raw = n.text ?? ''
    const marks = n.marks ?? []
    const note = marks.find((m) => m.type === 'noteLink')
    if (note) {
      const title = titleOf(String(note.attrs?.atURI))
      out += title ? (title === raw ? `[[${title}]]` : `[[${title}|${raw}]]`) : esc(raw)
      continue
    }
    let t = marks.some((m) => m.type === 'code') ? '`' + raw.replace(/`/g, 'ˋ') + '`' : esc(raw)
    const lead = t.match(/^\s*/)?.[0] ?? ''
    const trail = t.match(/\s*$/)?.[0] ?? ''
    let core = t.slice(lead.length, t.length - trail.length)
    if (!core) { out += t; continue }
    for (const m of marks) {
      if (m.type === 'bold') core = `**${core}**`
      else if (m.type === 'italic') core = `*${core}*`
      else if (m.type === 'strike') core = `~~${core}~~`
      else if (m.type === 'highlight') core = `==${core}==`
      else if (m.type === 'underline') core = `<u>${core}</u>`
      else if (m.type === 'link') core = `[${core}](${String(m.attrs?.href ?? '')})`
    }
    out += lead + core + trail
  }
  return out
}

function nodeToMd(n: JSONContent, titleOf: (uri: string) => string | null, indent = ''): string {
  switch (n.type) {
    case 'paragraph': return indent + inline(n.content, titleOf)
    case 'heading': return '#'.repeat(Number(n.attrs?.level ?? 1)) + ' ' + inline(n.content, titleOf)
    case 'blockquote': return (n.content ?? []).map((p) => '> ' + inline(p.content, titleOf)).join('\n>\n')
    case 'codeBlock': return '```' + (n.attrs?.language ?? '') + '\n' + (n.content ?? []).map((t) => t.text ?? '').join('') + '\n```'
    case 'horizontalRule': return '---'
    case 'bulletList':
    case 'orderedList': {
      let i = Number(n.attrs?.start ?? 1)
      return (n.content ?? []).map((li) => {
        const bullet = n.type === 'orderedList' ? `${i++}. ` : '- '
        const [first, ...rest] = li.content ?? []
        const head = indent + bullet + inline(first?.content, titleOf)
        const sub = rest.map((c) => nodeToMd(c, titleOf, indent + '    ')).join('\n')
        return sub ? head + '\n' + sub : head
      }).join('\n')
    }
    case 'leafletRaw': {
      try { return plainOf(JSON.parse(String(n.attrs?.json)) as Json) } catch { return '' }
    }
    default: return ''
  }
}

export function noteToMarkdown(note: Note, titleOf: (uri: string) => string | null): string {
  const page = note.content.pages?.[0] as Obj | undefined
  const blocks = Array.isArray(page?.blocks) ? (page!.blocks as Obj[]) : []
  const body = blocks.map((b) => nodeToMd(blockToNode(b), titleOf)).filter((s) => s !== '').join('\n\n')
  const q = (s: string) => JSON.stringify(s)
  const front = [
    '---',
    `title: ${q(note.title)}`,
    note.tags.length ? `tags: [${note.tags.map(q).join(', ')}]` : null,
    `created: ${note.createdAt}`,
    `updated: ${note.updatedAt}`,
    // The AT address only for a note that is published, where it answers; otherwise Garden's own key.
    note.publishedAt ? `at-uri: ${q(`at://${note.did}/site.standard.document/${note.rkey}`)}` : `garden-key: ${q(note.rkey)}`,
    '---',
  ].filter(Boolean).join('\n')
  return `${front}\n\n${body}\n`
}

/** A file name from a title: what Obsidian resolves [[Title]] to, minus characters file systems refuse. */
export function fileName(title: string, taken: Set<string>, rkey: string): string {
  let base = title.replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || rkey
  if (taken.has(base.toLowerCase())) base = `${base} (${rkey})`
  taken.add(base.toLowerCase())
  return base + '.md'
}
