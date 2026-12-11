// The editor's schema beyond Tiptap's starter kit: Leaflet's fields Garden keeps but doesn't edit, links
// between notes (Leaflet's atMention facet), facets Garden doesn't know, and blocks Garden doesn't know.
import { Extension, Mark, Node, mergeAttributes, type Editor, type Range } from '@tiptap/core'
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from '@tiptap/suggestion'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Node as PMNode } from '@tiptap/pm/model'
import { plainOf, type Json } from './leaflet'

export const LeafletAttrs = Extension.create({
  name: 'leafletAttrs',
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading', 'blockquote', 'codeBlock', 'horizontalRule', 'bulletList', 'orderedList', 'listItem'],
        attributes: { leaflet: { default: null, rendered: false, keepOnSplit: false } },
      },
    ]
  },
})

export const NoteLink = Mark.create({
  name: 'noteLink',
  inclusive: false,
  excludes: 'link',
  addAttributes() {
    return {
      atURI: { default: null, parseHTML: (el) => el.getAttribute('data-at-uri'), renderHTML: (a) => ({ 'data-at-uri': a.atURI }) },
      href: { default: null, rendered: false },
    }
  },
  parseHTML() {
    return [{ tag: 'a[data-at-uri]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['a', mergeAttributes(HTMLAttributes, { class: 'note-link', title: 'Ctrl+click (Cmd+click on a Mac), or Ctrl+Enter, to open' }), 0]
  },
})

export const Highlight = Mark.create({
  name: 'highlight',
  addAttributes() {
    return { leaflet: { default: null, rendered: false } }
  },
  parseHTML() {
    return [{ tag: 'mark' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['mark', HTMLAttributes, 0]
  },
})

export const FacetRaw = Mark.create({
  name: 'facetRaw',
  excludes: '',
  addAttributes() {
    return { features: { default: '[]', rendered: false } }
  },
  parseHTML() {
    return [{ tag: 'span[data-facet-raw]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-facet-raw': '', class: 'facet-raw' }), 0]
  },
})

/** A Leaflet block Garden doesn't know: shown as its plain text, never edited, saved exactly as read. */
export const LeafletRaw = Node.create({
  name: 'leafletRaw',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes() {
    return { json: { default: '{}', rendered: false } }
  },
  parseHTML() {
    return [{ tag: 'div[data-leaflet-raw]' }]
  },
  renderHTML({ node }) {
    let label = 'block'
    let text = ''
    try {
      const v = JSON.parse(String(node.attrs.json)) as Json
      const block = v && typeof v === 'object' && !Array.isArray(v) ? (v.block as Json) : null
      const t = block && typeof block === 'object' && !Array.isArray(block) ? block.$type : null
      label = typeof t === 'string' ? t.replace('pub.leaflet.blocks.', '') : 'block'
      text = plainOf(v)
    } catch {}
    return ['div', { 'data-leaflet-raw': '', class: 'leaflet-raw', contenteditable: 'false' },
      ['span', { class: 'leaflet-raw-label' }, `${label}, kept as it is`],
      ['div', { class: 'leaflet-raw-text' }, text || '(no text)']]
  },
})

// ---------- [[ links ----------

export interface LinkItem { title: string; rkey: string | null }
export interface LinkPickerState {
  items: LinkItem[]
  query: string
  rect: DOMRect | null
  select: (item: LinkItem) => void
}

export interface WikiLinkOptions {
  items: (query: string) => LinkItem[]
  /** Returns the AT address for the item, making an empty note first when the title is new. */
  resolve: (item: LinkItem) => string
  onState: (s: LinkPickerState | null) => void
  onKey: (e: KeyboardEvent) => boolean
}

export const WikiLink = Extension.create<WikiLinkOptions>({
  name: 'wikiLink',
  addOptions() {
    return { items: () => [], resolve: () => '', onState: () => {}, onKey: () => false }
  },
  addProseMirrorPlugins() {
    const o = this.options
    const insert = (editor: Editor, range: Range, item: LinkItem) => {
      const atURI = o.resolve(item)
      // A space after the link, unless one is already there.
      const next = editor.state.doc.textBetween(range.to, Math.min(range.to + 1, editor.state.doc.content.size), '\n', '\n')
      editor
        .chain()
        .focus()
        .deleteRange(range)
        .insertContent([
          { type: 'text', text: item.title, marks: [{ type: 'noteLink', attrs: { atURI } }] },
          ...(next === ' ' ? [] : [{ type: 'text', text: ' ' }]),
        ])
        .run()
    }
    return [
      Suggestion<LinkItem, LinkItem>({
        pluginKey: new PluginKey('wikiLink'),
        editor: this.editor,
        char: '[[',
        allowSpaces: true,
        items: ({ query }) => o.items(query),
        command: ({ editor, range, props }) => insert(editor, range, props),
        render: () => {
          const push = (p: SuggestionProps<LinkItem, LinkItem>) =>
            o.onState({ items: p.items, query: p.query, rect: p.clientRect?.() ?? null, select: (it) => p.command(it) })
          return {
            onStart: push,
            onUpdate: push,
            onExit: () => o.onState(null),
            onKeyDown: (p: SuggestionKeyDownProps) => {
              if (p.event.key === 'Escape') { o.onState(null); return true }
              return o.onKey(p.event)
            },
          }
        },
      }),
    ]
  },
})

// The legacy app's LinkElement put a 16 px external-link icon after every link, opening it in a new tab
// (legacy components/Plate/Editor.jsx, icons.jsx ExternalLinkIcon). Here it's a widget after each run of text
// carrying one link, outside the note's content, so it never reaches the saved record.
const linkOutKey = new PluginKey('linkOut')
function linkOutIcon(href: string): HTMLElement {
  const a = document.createElement('a')
  a.href = href
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
  a.contentEditable = 'false'
  a.setAttribute('aria-label', `Open ${href} in a new tab`) // legacy's had no name; this one doesn't repeat the bar's
  a.className = 'link-out'
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 20 20')
  svg.setAttribute('fill', 'currentColor')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('class', 'inline w-4 h-4')
  for (const d of ['M11 3a1 1 0 100 2h2.586l-6.293 6.293a1 1 0 101.414 1.414L15 6.414V9a1 1 0 102 0V4a1 1 0 00-1-1h-5z',
    'M5 5a2 2 0 00-2 2v8a2 2 0 002 2h8a2 2 0 002-2v-3a1 1 0 10-2 0v3H5V7h3a1 1 0 000-2H5z']) {
    const path = document.createElementNS(ns, 'path')
    path.setAttribute('d', d)
    svg.appendChild(path)
  }
  a.appendChild(svg)
  return a
}
function linkOutDecorations(doc: PMNode): DecorationSet {
  const decos: Decoration[] = []
  let run: { href: string; end: number } | null = null
  const flush = () => {
    if (run) { const href = run.href; decos.push(Decoration.widget(run.end, () => linkOutIcon(href), { side: 1, key: `link-out:${run.end}:${href}`, ignoreSelection: true })) }
    run = null
  }
  doc.descendants((node, pos) => {
    if (!node.isText) { if (!node.isInline) flush(); return }
    const link = node.marks.find((m) => m.type.name === 'link')
    const href = link ? String(link.attrs.href ?? '') : null
    if (run && (href !== run.href || pos !== run.end)) flush()
    if (href) run = { href, end: pos + node.nodeSize }
  })
  flush()
  return DecorationSet.create(doc, decos)
}
export const LinkOut = Extension.create({
  name: 'linkOut',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: linkOutKey,
      state: {
        init: (_, state) => linkOutDecorations(state.doc),
        apply: (tr, old) => (tr.docChanged ? linkOutDecorations(tr.doc) : old),
      },
      props: { decorations(state) { return linkOutKey.getState(state) } },
    })]
  },
})
