// The editor's schema beyond Tiptap's starter kit: Leaflet's fields Garden keeps but doesn't edit, links
// between notes (Leaflet's atMention facet), facets Garden doesn't know, and blocks Garden doesn't know.
import { Extension, Mark, Node, mergeAttributes, type Editor, type Range } from '@tiptap/core'
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from '@tiptap/suggestion'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Mark as PMMark, Node as PMNode } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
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

// The legacy app's [[title]] links (components/Plate/plugins/concept.jsx; Editor.jsx's ConceptElement,
// ConceptStartLeaf and ConceptEndLeaf). As there, a link is whatever text reads [[title]]: the brackets stay in
// the text, which is all the note saves. The editor marks each match as a concept (a mark the saved record
// never carries: markToFeatures drops it), drawn as legacy's my-green span; its brackets are half faded until
// the pointer is over it, when a 16 px icon after the closing brackets goes to the note of that title.
const CONCEPT = /\[\[([^\[\]]*)\]\]/g
const conceptKey = new PluginKey('concept')

export interface ConceptOptions {
  href: (name: string) => string
  open: (name: string) => void
}

/** The concept marks the text calls for, where they differ from the marks there; null when they agree. */
function conceptFix(state: EditorState) {
  const type = state.schema.marks.concept
  if (!type) return null
  let tr: Transaction | null = null
  state.doc.descendants((block, pos) => {
    if (!block.isTextblock) return true
    if (!block.type.allowsMarkType(type)) return false
    let text = ''
    const at: number[] = []
    const have: (string | null)[] = []
    block.forEach((child, offset) => {
      const n = child.isText ? child.text!.length : 1
      const m = type.isInSet(child.marks)
      for (let i = 0; i < n; i++) { at.push(pos + 1 + offset + i); have.push(m ? String(m.attrs.name) : null) }
      text += child.isText ? child.text : '\ufffc'
    })
    const want: (string | null)[] = have.map(() => null)
    const spans: { from: number; to: number; name: string }[] = []
    for (const m of text.matchAll(CONCEPT)) {
      const i = m.index ?? 0
      for (let k = i; k < i + m[0].length; k++) want[k] = m[1]
      spans.push({ from: at[i], to: at[i + m[0].length - 1] + 1, name: m[1] })
    }
    if (want.every((w, i) => w === have[i])) return false
    tr ??= state.tr
    tr.removeMark(pos + 1, pos + 1 + block.content.size, type)
    for (const sp of spans) tr.addMark(sp.from, sp.to, type.create({ name: sp.name }))
    return false
  })
  const fix = tr as Transaction | null
  if (!fix || !fix.docChanged) return null
  return fix.setMeta('addToHistory', false).setMeta(conceptKey, true)
}

/** True for a transaction that only marked [[title]] links, which is no edit to the note. */
export const onlyConcepts = (tr: Transaction) => tr.getMeta(conceptKey) === true

function conceptIcon(name: string, o: ConceptOptions): HTMLElement {
  const a = document.createElement('a')
  a.href = o.href(name)
  a.contentEditable = 'false'
  a.className = 'concept-out hidden group-hover:inline'
  a.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return
    e.preventDefault()
    o.open(name)
  })
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 20 20')
  svg.setAttribute('fill', 'currentColor')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('class', 'h-4 w-4 inline hover:scale-125')
  for (const d of ['M11 3a1 1 0 100 2h2.586l-6.293 6.293a1 1 0 101.414 1.414L15 6.414V9a1 1 0 102 0V4a1 1 0 00-1-1h-5z',
    'M5 5a2 2 0 00-2 2v8a2 2 0 002 2h8a2 2 0 002-2v-3a1 1 0 10-2 0v3H5V7h3a1 1 0 000-2H5z']) {
    const path = document.createElementNS(ns, 'path')
    path.setAttribute('d', d)
    svg.appendChild(path)
  }
  a.appendChild(svg)
  return a
}

function conceptDecorations(doc: PMNode, o: ConceptOptions): DecorationSet {
  const decos: Decoration[] = []
  let run: { from: number; to: number; mark: PMMark } | null = null
  const flush = () => {
    if (!run) return
    const { from, to, mark } = run
    const name = String(mark.attrs.name)
    decos.push(Decoration.inline(from, from + 2, { class: 'opacity-50 group-hover:opacity-100' }))
    decos.push(Decoration.inline(to - 2, to, { class: 'opacity-50 group-hover:opacity-100 relative' }))
    decos.push(Decoration.widget(to, () => conceptIcon(name, o), { side: -1, marks: [mark], key: `concept:${to}:${name}`, ignoreSelection: true, stopEvent: () => true }))
    run = null
  }
  doc.descendants((node, pos) => {
    if (!node.isText) { if (!node.isInline) flush(); return }
    const m = node.marks.find((x) => x.type.name === 'concept')
    if (run && (!m || pos !== run.to || !m.eq(run.mark))) flush()
    if (m) run = run ? { ...run, to: pos + node.nodeSize } : { from: pos, to: pos + node.nodeSize, mark: m }
  })
  flush()
  return DecorationSet.create(doc, decos)
}

export const Concept = Mark.create<ConceptOptions>({
  name: 'concept',
  inclusive: false,
  addOptions() {
    return { href: () => '#/', open: () => {} }
  },
  addAttributes() {
    return { name: { default: '', rendered: false } }
  },
  renderHTML() {
    return ['span', { class: 'text-my-green group' }, 0]
  },
  addProseMirrorPlugins() {
    const o = this.options
    return [new Plugin({
      key: conceptKey,
      state: {
        init: (_, state) => conceptDecorations(state.doc, o),
        apply: (tr, old) => (tr.docChanged ? conceptDecorations(tr.doc, o) : old),
      },
      props: { decorations(state) { return conceptKey.getState(state) } },
      appendTransaction: (trs, _old, state) => (trs.some((t) => t.docChanged && !onlyConcepts(t)) ? conceptFix(state) : null),
      // A note opens with its links marked, as a change to no one's text.
      view: (view) => {
        const id = setTimeout(() => { if (!view.isDestroyed) { const tr = conceptFix(view.state); if (tr) view.dispatch(tr) } }, 0)
        return { destroy: () => clearTimeout(id) }
      },
    })]
  },
})
