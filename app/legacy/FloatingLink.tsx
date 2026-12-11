'use client'

// The legacy app's link editing: Plate 18's PlateFloatingLink and LinkToolbarButton (@udecode/plate-ui-link and
// @udecode/plate-link 18.7.0, MIT), with their markup, Tailwind classes standing in for their styles, and their
// behaviour on this app's Tiptap link mark. The link control, or Ctrl/Cmd+K, opens a form under the selection:
// "Paste link" and "Text to display"; Enter makes the link when the address is a URL, a click outside closes it.
// With the cursor in a link, a bar under it offers Edit link, open in a new tab and unlink. Escape goes from the
// form back to the bar, and closes the bar. Plate's insert form ignored Escape; here it closes the form too, so
// the keyboard has a way out. Icons: Plate's own (Material Design paths, Apache 2.0).
import { useCallback, useEffect, useRef, useState } from 'react'
import { getMarkRange, type Editor } from '@tiptap/react'

const icon = (d: string) => function Icon({ width = 18 }: { width?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={width} height={width} focusable="false" aria-hidden="true" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
      <path d={d} />
    </svg>
  )
}
const LinkIcon = icon('M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z')
const ShortTextIcon = icon('M4 9h16v2H4V9zm0 4h10v2H4v-2z')
const LaunchIcon = icon('M19 19H5V5h7V3H5a2 2 0 00-2 2v14a2 2 0 002 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z')
const LinkOffIcon = icon('M17 7h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1 0 1.43-.98 2.63-2.31 2.98l1.46 1.46C20.88 15.61 22 13.95 22 12c0-2.76-2.24-5-5-5zm-1 4h-2.19l2 2H16zM2 4.27l3.11 3.11A4.991 4.991 0 002 12c0 2.76 2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1 0-1.59 1.21-2.9 2.76-3.07L8.73 11H8v2h2.73L13 15.27V17h1.73l4.01 4L20 19.74 3.27 3 2 4.27z')

// plate-core's isUrl, as it was.
const protocolAndDomainRE = /^(?:\w+:)?\/\/(\S+)$/
const localhostDomainRE = /^localhost[:?\d]*(?:[^:?\d]\S*)?$/
const nonLocalhostDomainRE = /^[^\s.]+\.\S{2,}$/
export function isUrl(s: string): boolean {
  const rest = s.match(protocolAndDomainRE)?.[1]
  if (!rest) return false
  try { new URL(s) } catch { return false }
  return localhostDomainRE.test(rest) || nonLocalhostDomainRE.test(rest)
}

// Plate's floating styles: floatingRootCss, floatingRowCss, the input wrappers, plateButtonCss.
const root = 'bg-white rounded z-20 shadow-[rgb(15_15_15/5%)_0_0_0_1px,rgb(15_15_15/10%)_0_3px_6px,rgb(15_15_15/20%)_0_9px_24px]'
const inputRow = 'flex items-center py-1 pr-2'
const iconWrap = 'flex items-center px-2 text-gray-400'
const input = 'border-none bg-transparent h-8 grow p-0 leading-5 focus:outline-none text-base'
const button = 'relative inline-flex justify-center items-center text-center max-w-full border-0 font-medium cursor-pointer bg-white hover:bg-gray-100 active:bg-gray-200 py-1 text-sm rounded-[3px]'
const divider = 'w-px h-5 bg-gray-200 mx-2'

export type Mode = { kind: 'insert'; from: number; to: number } | { kind: 'edit'; from: number; to: number; href: string; editing: boolean }

function linkAt(editor: Editor): { from: number; to: number; href: string } | null {
  if (!editor.isActive('link')) return null
  const type = editor.schema.marks.link
  const { $from } = editor.state.selection
  const range = getMarkRange($from, type) ?? (editor.state.selection.empty ? null : getMarkRange(editor.state.doc.resolve($from.pos + 1), type))
  if (!range) return null
  return { ...range, href: String(editor.getAttributes('link').href ?? '') }
}

// Under the range, or above it when there's no room below (floating-ui's bottom-start, offset 12, flip padding 96).
function place(editor: Editor, from: number, height: number): React.CSSProperties {
  const a = editor.view.coordsAtPos(from)
  const left = Math.max(8, Math.min(a.left, window.innerWidth - 338))
  if (a.bottom + 12 + height > window.innerHeight - 96 && a.top - 12 - height > 0) return { position: 'fixed', left, top: a.top - 12 - height }
  return { position: 'fixed', left, top: a.bottom + 12 }
}

export function useFloatingLink(editor: Editor) {
  const [mode, setMode] = useState<Mode | null>(null)
  const modeRef = useRef(mode)
  modeRef.current = mode
  // legacy's triggerFloatingLink: in a link, edit it; else open the form, unless the selection crosses blocks.
  const trigger = useCallback(() => {
    const m = modeRef.current
    if (m?.kind === 'edit') { setMode({ ...m, editing: true }); return }
    if (m) return
    const { from, to, $from, $to } = editor.state.selection
    if (!$from.sameParent($to)) return
    if (linkAt(editor)) return
    setMode({ kind: 'insert', from, to })
  }, [editor])
  // The bar follows the cursor in and out of links, as Plate's edit root did.
  useEffect(() => {
    const f = () => {
      const m = modeRef.current
      if (m?.kind === 'insert' || (m?.kind === 'edit' && m.editing)) return
      const l = linkAt(editor)
      setMode(l ? { kind: 'edit', ...l, editing: false } : null)
    }
    editor.on('selectionUpdate', f)
    editor.on('update', f)
    return () => { editor.off('selectionUpdate', f); editor.off('update', f) }
  }, [editor])
  return { mode, setMode, trigger }
}

export function FloatingLink({ editor, mode, setMode }: { editor: Editor; mode: Mode | null; setMode: (m: Mode | null) => void }) {
  const formRef = useRef<HTMLDivElement>(null)
  const urlRef = useRef<HTMLInputElement>(null)
  const showForm = mode?.kind === 'insert' || (mode?.kind === 'edit' && mode.editing)
  const initialText = !mode ? '' : (() => {
    const t = editor.state.doc.textBetween(mode.from, mode.to, ' ')
    return mode.kind === 'edit' && t === mode.href ? '' : t
  })()
  const [url, setUrl] = useState('')
  const [text, setText] = useState('')
  useEffect(() => {
    if (!showForm || !mode) return
    setUrl(mode.kind === 'edit' ? mode.href : '')
    setText(initialText)
    setTimeout(() => urlRef.current?.focus(), 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showForm, mode?.from, mode?.to])

  // A click outside closes the form, as Plate's useOnClickOutside did for insert.
  useEffect(() => {
    if (mode?.kind !== 'insert') return
    const f = (e: MouseEvent) => {
      if (formRef.current && !formRef.current.contains(e.target as Node)) { setMode(null); editor.commands.focus() }
    }
    document.addEventListener('mousedown', f)
    return () => document.removeEventListener('mousedown', f)
  }, [mode?.kind, editor, setMode])

  if (!mode) return null

  const submit = () => {
    if (!isUrl(url)) return false
    const shown = text.length ? text : (mode.from === mode.to ? url : editor.state.doc.textBetween(mode.from, mode.to, ' '))
    const current = editor.state.doc.textBetween(mode.from, mode.to, ' ')
    const chain = editor.chain().focus()
    if (shown !== current) {
      chain.insertContentAt({ from: mode.from, to: mode.to }, { type: 'text', text: shown, marks: [{ type: 'link', attrs: { href: url } }] })
    } else {
      chain.setTextSelection({ from: mode.from, to: mode.to }).setLink({ href: url })
    }
    chain.run()
    setMode(null)
    return true
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); submit() }
    else if (e.key === 'Escape') {
      e.preventDefault()
      if (mode.kind === 'edit') setMode({ ...mode, editing: false })
      else setMode(null)
      editor.commands.focus()
    }
  }

  if (showForm) {
    return (
      <div ref={formRef} className={root} style={place(editor, mode.from, 82)} onKeyDown={onKeyDown}>
        <div className="flex flex-col w-[330px] max-w-[calc(100vw-16px)]">
          <div className={inputRow}>
            <div className={iconWrap}><LinkIcon /></div>
            <input ref={urlRef} className={input} placeholder="Paste link" aria-label="Link address" value={url} onChange={(e) => setUrl(e.target.value)} />
          </div>
          <div className="h-px bg-gray-200" />
          <div className={inputRow}>
            <div className={iconWrap}><ShortTextIcon /></div>
            <input className={input} placeholder="Text to display" aria-label="Text to display" value={text} onChange={(e) => setText(e.target.value)} />
          </div>
        </div>
      </div>
    )
  }
  return (
    <div className={root} style={place(editor, mode.from, 36)}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setMode(null); editor.commands.focus() } }}>
      <div className="px-2 py-1 flex flex-row items-center">
        <button type="button" className={`${button} px-2.5`} onClick={() => mode.kind === 'edit' && setMode({ ...mode, editing: true })}>Edit link</button>
        <div className={divider} />
        <a className={`${button} px-1`} aria-label="Open link in a new tab" target="_blank" rel="noopener noreferrer" href={mode.kind === 'edit' ? mode.href : undefined}><LaunchIcon /></a>
        <div className={divider} />
        <button type="button" className={`${button} px-1`} aria-label="Unlink"
          onClick={() => editor.chain().focus().extendMarkRange('link').unsetLink().run()}><LinkOffIcon /></button>
      </div>
    </div>
  )
}

