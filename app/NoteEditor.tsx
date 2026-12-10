'use client'

import { useEffect, useRef, useState } from 'react'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Placeholder } from '@tiptap/extensions'
import { contentToDoc, docToContent, type Content } from '@/lib/leaflet'
import { FacetRaw, Highlight, LeafletAttrs, LeafletRaw, NoteLink, WikiLink, type LinkItem, type LinkPickerState } from '@/lib/extensions'

interface Props {
  noteKey: string
  content: Content
  linkItems: (query: string) => LinkItem[]
  resolveLink: (item: LinkItem) => string
  onChange: (content: Content) => void
  onOpenLink: (atURI: string) => void
}

export default function NoteEditor({ noteKey, content, linkItems, resolveLink, onChange, onOpenLink }: Props) {
  const [picker, setPicker] = useState<LinkPickerState | null>(null)
  const [active, setActive] = useState(0)
  // The extensions are built once; they reach the latest props and picker state through refs.
  const live = useRef({ linkItems, resolveLink, onChange, onOpenLink, content, picker, active })
  live.current = { linkItems, resolveLink, onChange, onOpenLink, content, picker, active }
  const initial = contentToDoc(content)

  const editor = useEditor(
    {
      immediatelyRender: false,
      editable: initial.editable,
      content: initial.doc,
      extensions: [
        StarterKit.configure({ link: { openOnClick: false, autolink: true }, heading: { levels: [1, 2, 3, 4, 5, 6] } }),
        LeafletAttrs,
        Placeholder.configure({ placeholder: 'Start writing. Type [[ to link a note.' }),
        NoteLink,
        Highlight,
        FacetRaw,
        LeafletRaw,
        WikiLink.configure({
          items: (q) => live.current.linkItems(q),
          resolve: (it) => live.current.resolveLink(it),
          onState: (s) => { setPicker(s); setActive(0) },
          onKey: (e) => {
            const p = live.current.picker
            if (!p) return false
            const n = p.items.length
            if (e.key === 'ArrowDown') { setActive((a) => (n ? (a + 1) % n : 0)); return true }
            if (e.key === 'ArrowUp') { setActive((a) => (n ? (a - 1 + n) % n : 0)); return true }
            if (e.key === 'Enter' || e.key === 'Tab') {
              const it = p.items[live.current.active]
              if (it) { p.select(it); return true }
            }
            return false
          },
        }),
      ],
      editorProps: {
        attributes: { class: 'note-body', 'aria-label': 'Note text', 'aria-multiline': 'true', role: 'textbox' },
        handleClick: (_view, _pos, event) => {
          const a = (event.target as HTMLElement | null)?.closest?.('a[data-at-uri]')
          if (a && (event.metaKey || event.ctrlKey)) {
            const uri = a.getAttribute('data-at-uri')
            if (uri) { live.current.onOpenLink(uri); return true }
          }
          return false
        },
        handleKeyDown: (view, event) => {
          // Ctrl/Cmd+Enter on a link opens it, the keyboard path to what a click does.
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            const { $from } = view.state.selection
            const m = $from.marks().find((mk) => mk.type.name === 'noteLink')
            if (m?.attrs.atURI) { live.current.onOpenLink(String(m.attrs.atURI)); return true }
          }
          return false
        },
      },
      onUpdate: ({ editor }) => {
        live.current.onChange(docToContent(editor.getJSON(), live.current.content))
      },
    },
    [noteKey],
  )

  return (
    <div className="editor">
      {editor && initial.editable ? <Toolbar editor={editor} /> : null}
      {!initial.editable ? (
        <p className="editor-readonly">This note's first page isn't a Leaflet linear document, so Garden shows it as it is and doesn't edit it.</p>
      ) : null}
      <EditorContent editor={editor} />
      {picker ? (
        <div
          className="link-picker"
          role="listbox"
          aria-label="Link to a note"
          style={pickerStyle(picker.rect)}
        >
          {picker.items.length === 0 ? <div className="link-picker-empty">Type a title</div> : null}
          {picker.items.map((it, i) => (
            <button
              key={(it.rkey ?? 'new') + it.title}
              type="button"
              role="option"
              aria-selected={i === active}
              className={i === active ? 'link-picker-item active' : 'link-picker-item'}
              onMouseDown={(e) => { e.preventDefault(); picker.select(it) }}
            >
              {it.rkey ? it.title : <>New note: <strong>{it.title}</strong></>}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

// Below the cursor, or above it when the cursor sits in the lower part of the screen, where a phone's
// keyboard would cover the list.
function pickerStyle(rect: DOMRect | null): React.CSSProperties | undefined {
  if (!rect) return undefined
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - 268))
  if (rect.bottom > window.innerHeight * 0.55) return { position: 'fixed', bottom: window.innerHeight - rect.top + 6, left }
  return { position: 'fixed', top: rect.bottom + 6, left }
}

function Toolbar({ editor }: { editor: Editor }) {
  const [, bump] = useState(0)
  const [focusIdx, setFocusIdx] = useState(0)
  const bar = useRef<HTMLDivElement>(null)
  // One Tab stop for the whole toolbar; arrow keys, Home and End move within it.
  const onKeyDown = (e: React.KeyboardEvent) => {
    const tools = Array.from(bar.current?.querySelectorAll<HTMLButtonElement>('button.tool') ?? [])
    const i = tools.indexOf(document.activeElement as HTMLButtonElement)
    if (i < 0) return
    let j = i
    if (e.key === 'ArrowRight') j = (i + 1) % tools.length
    else if (e.key === 'ArrowLeft') j = (i - 1 + tools.length) % tools.length
    else if (e.key === 'Home') j = 0
    else if (e.key === 'End') j = tools.length - 1
    else return
    e.preventDefault()
    setFocusIdx(j)
    tools[j].focus()
  }
  let n = 0
  useEffect(() => {
    const f = () => bump((n) => n + 1)
    editor.on('transaction', f)
    return () => { editor.off('transaction', f) }
  }, [editor])
  const b = (label: string, isActive: boolean, run: () => void, text: React.ReactNode) => {
    const idx = n++
    return (
      <button type="button" className="tool" aria-label={label} title={label} aria-pressed={isActive}
        tabIndex={idx === focusIdx ? 0 : -1} onFocus={() => setFocusIdx(idx)}
        onMouseDown={(e) => e.preventDefault()} onClick={run}>{text}</button>
    )
  }
  const c = () => editor.chain().focus()
  return (
    <div className="toolbar" role="toolbar" aria-label="Formatting" ref={bar} onKeyDown={onKeyDown}>
      {b('Bold (Ctrl+B)', editor.isActive('bold'), () => c().toggleBold().run(), <strong>B</strong>)}
      {b('Italic (Ctrl+I)', editor.isActive('italic'), () => c().toggleItalic().run(), <em>I</em>)}
      {b('Underline (Ctrl+U)', editor.isActive('underline'), () => c().toggleUnderline().run(), <u>U</u>)}
      {b('Strikethrough', editor.isActive('strike'), () => c().toggleStrike().run(), <s>S</s>)}
      {b('Inline code', editor.isActive('code'), () => c().toggleCode().run(), <code>{'<>'}</code>)}
      <span className="tool-sep" aria-hidden="true" />
      {b('Heading 1', editor.isActive('heading', { level: 1 }), () => c().toggleHeading({ level: 1 }).run(), 'H1')}
      {b('Heading 2', editor.isActive('heading', { level: 2 }), () => c().toggleHeading({ level: 2 }).run(), 'H2')}
      {b('Heading 3', editor.isActive('heading', { level: 3 }), () => c().toggleHeading({ level: 3 }).run(), 'H3')}
      {b('Quote', editor.isActive('blockquote'), () => c().toggleBlockquote().run(), '“')}
      {b('Bulleted list', editor.isActive('bulletList'), () => c().toggleBulletList().run(), '•')}
      {b('Numbered list', editor.isActive('orderedList'), () => c().toggleOrderedList().run(), '1.')}
      {b('Code block', editor.isActive('codeBlock'), () => c().toggleCodeBlock().run(), '{ }')}
      {b('Divider', false, () => c().setHorizontalRule().run(), '―')}
      <span className="tool-hint">[[ links a note; Ctrl+click opens one</span>
    </div>
  )
}
