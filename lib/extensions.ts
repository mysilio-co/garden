// The editor's schema beyond Tiptap's starter kit: Leaflet's fields Garden keeps but doesn't edit, links
// between notes (Leaflet's atMention facet), facets Garden doesn't know, and blocks Garden doesn't know.
import { Extension, Mark, Node, mergeAttributes, type Editor, type Range } from '@tiptap/core'
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from '@tiptap/suggestion'
import { PluginKey } from '@tiptap/pm/state'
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
