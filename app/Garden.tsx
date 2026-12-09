'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import NoteEditor from './NoteEditor'
import { contentText, type Content } from '@/lib/leaflet'
import { backlinkIndex, linkContext, outgoing, renameLinkText, uriOf } from '@/lib/links'
import { deleteNote, listNotes, newNote, putNote, putNotes, type Note } from '@/lib/store'
import { parseNoteUri } from '@/lib/tid'
import { fileName, noteToMarkdown } from '@/lib/markdown'
import { zip } from '@/lib/zip'
import type { LinkItem } from '@/lib/extensions'
import type { OAuthSession } from '@/lib/oauth'

type View = { kind: 'home' } | { kind: 'note'; rkey: string } | { kind: 'compost' }

function readHash(): View {
  const h = typeof window === 'undefined' ? '' : window.location.hash
  const m = /^#\/note\/([a-z2-7]{13})$/.exec(h)
  if (m) return { kind: 'note', rkey: m[1] }
  if (h === '#/compost') return { kind: 'compost' }
  return { kind: 'home' }
}
function hashOf(v: View): string {
  return v.kind === 'note' ? `#/note/${v.rkey}` : v.kind === 'compost' ? '#/compost' : '#/'
}

const isEmpty = (n: Note) => contentText(n.content).trim() === ''
const today = () => new Date().toISOString().slice(0, 10)

export default function Garden({ session, handle, onSignOut }: { session: OAuthSession; handle: string | null; onSignOut: () => void }) {
  const did = session.did
  const [notes, setNotes] = useState<Note[] | null>(null)
  const [view, setView] = useState<View>({ kind: 'home' })
  const [query, setQuery] = useState('')
  const notesRef = useRef<Note[]>([])
  notesRef.current = notes ?? []
  const saveTimer = useRef<Record<string, ReturnType<typeof setTimeout>>>({})

  useEffect(() => {
    listNotes(did).then(setNotes)
    const onHash = () => setView(readHash())
    onHash()
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [did])

  const go = (v: View) => {
    window.location.hash = hashOf(v)
    setView(v)
  }

  const replace = useCallback((changed: Note[]) => {
    setNotes((prev) => {
      const byKey = new Map((prev ?? []).map((n) => [n.key, n]))
      for (const n of changed) byKey.set(n.key, n)
      return [...byKey.values()]
    })
  }, [])

  const live = (notes ?? []).filter((n) => !n.compostedAt)
  const compost = (notes ?? []).filter((n) => n.compostedAt)
  const back = useMemo(() => backlinkIndex(notes ?? []), [notes])
  const byUri = useMemo(() => new Map((notes ?? []).map((n) => [uriOf(n), n])), [notes])
  const current = view.kind === 'note' ? (notes ?? []).find((n) => n.rkey === view.rkey) : undefined

  function create(title = ''): Note {
    const n = newNote(did, title)
    replace([n])
    putNote(n)
    return n
  }

  function save(n: Note, now = true) {
    const next = { ...n, updatedAt: new Date().toISOString() }
    replace([next])
    clearTimeout(saveTimer.current[n.key])
    if (now) putNote(next)
    else saveTimer.current[n.key] = setTimeout(() => putNote(next), 300)
    return next
  }

  function onContent(key: string, content: Content) {
    const n = notesRef.current.find((x) => x.key === key)
    if (n) save({ ...n, content }, false)
  }

  function rename(n: Note, title: string) {
    const old = n.title
    const renamed = save({ ...n, title })
    if (!old || old === title) return
    const uri = uriOf(renamed)
    const changed: Note[] = []
    for (const other of notesRef.current) {
      if (other.key === n.key) continue
      const c = renameLinkText(other.content, uri, old, title)
      if (c) changed.push({ ...other, content: c, updatedAt: new Date().toISOString() })
    }
    if (changed.length) { replace(changed); putNotes(changed) }
  }

  function linkItems(q: string): LinkItem[] {
    const s = q.trim().toLowerCase()
    const found = notesRef.current
      .filter((n) => !n.compostedAt && n.title && n.title.toLowerCase().includes(s))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 8)
      .map((n) => ({ title: n.title, rkey: n.rkey }))
    const exact = notesRef.current.some((n) => !n.compostedAt && n.title.toLowerCase() === s)
    return q.trim() && !exact ? [...found, { title: q.trim(), rkey: null }] : found
  }

  function resolveLink(it: LinkItem): string {
    if (it.rkey) return uriOf({ did, rkey: it.rkey } as Note)
    return uriOf(create(it.title))
  }

  function exportAll() {
    const all = notesRef.current
    const taken = new Set<string>()
    const names = new Map(all.map((n) => [uriOf(n), fileName(n.title, taken, n.rkey)]))
    const titleOf = (uri: string) => names.get(uri)?.replace(/\.md$/, '') ?? null
    const enc = new TextEncoder()
    const files = all.map((n) => ({
      name: (n.compostedAt ? 'compost/' : '') + names.get(uriOf(n))!,
      data: enc.encode(noteToMarkdown(n, titleOf)),
    }))
    const blob = new Blob([zip(files) as BlobPart], { type: 'application/zip' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `garden-${new Date().toISOString().slice(0, 10)}.zip`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  function openUri(uri: string) {
    const p = parseNoteUri(uri)
    if (p && p.did === did) go({ kind: 'note', rkey: p.rkey })
  }

  function toCompost(n: Note) {
    save({ ...n, compostedAt: new Date().toISOString() })
    go({ kind: 'home' })
  }
  function restore(n: Note) {
    const { compostedAt: _gone, ...rest } = n
    save(rest as Note)
  }
  function destroy(n: Note) {
    setNotes((prev) => (prev ?? []).filter((x) => x.key !== n.key))
    deleteNote(n.key)
  }

  const q = query.trim().toLowerCase()
  const listed = live
    .filter((n) => {
      if (!q) return true
      if (q.startsWith('#')) return n.tags.some((t) => t.toLowerCase() === q.slice(1))
      return n.title.toLowerCase().includes(q) || contentText(n.content).toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q))
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

  return (
    <div className="garden">
      <header className="garden-bar">
        <a className="garden-wordmark" href="#/" onClick={(e) => { e.preventDefault(); go({ kind: 'home' }) }}>mysilio</a>
        <span className="garden-who">@{handle ?? did}</span>
        <button type="button" className="btn-glass" onClick={onSignOut}>Sign out</button>
      </header>
      <div className="garden-body">
        <nav className="garden-side" aria-label="Notes">
          <button type="button" className="btn-primary" onClick={() => go({ kind: 'note', rkey: create().rkey })}>New note</button>
          <label className="visually-hidden" htmlFor="search">Search notes</label>
          <input id="search" className="ipt side-search" type="search" placeholder="Search, or #tag" value={query}
            onChange={(e) => setQuery(e.target.value)} />
          <ul className="side-list">
            <li><button type="button" className={view.kind === 'home' ? 'side-link active' : 'side-link'} onClick={() => go({ kind: 'home' })}>Today</button></li>
            {listed.map((n) => (
              <li key={n.key}>
                <button type="button" className={current?.key === n.key ? 'side-link active' : 'side-link'}
                  onClick={() => go({ kind: 'note', rkey: n.rkey })}>
                  {n.title || <span className="untitled">Untitled</span>}
                  {isEmpty(n) ? <span className="side-badge">to write</span> : null}
                </button>
              </li>
            ))}
            {notes && q && listed.length === 0 ? <li className="side-none">No notes match.</li> : null}
          </ul>
          <button type="button" className={view.kind === 'compost' ? 'side-link active' : 'side-link'} onClick={() => go({ kind: 'compost' })}>
            Compost ({compost.length})
          </button>
          <button type="button" className="side-link" onClick={exportAll} disabled={!notes?.length}>Export as markdown (.zip)</button>
          <p className="side-note">Notes are kept in this browser only, for now. Nothing is written to your account. Export keeps a copy you can open in Obsidian.</p>
        </nav>
        <main className="garden-main">
          {notes === null ? <p>Opening your garden…</p> : null}
          {notes && view.kind === 'home' ? (
            <Home notes={live} open={(n) => go({ kind: 'note', rkey: n.rkey })} create={() => go({ kind: 'note', rkey: create().rkey })} />
          ) : null}
          {notes && view.kind === 'compost' ? (
            <Compost notes={compost} restore={restore} destroy={destroy} />
          ) : null}
          {notes && view.kind === 'note' && !current ? <p>That note isn&apos;t in this browser.</p> : null}
          {current ? (
            <article className="note" key={current.key}>
              {current.compostedAt ? (
                <p className="note-banner">This note is in the compost. <button type="button" className="btn-link" onClick={() => restore(current)}>Restore it</button></p>
              ) : null}
              <label className="visually-hidden" htmlFor="title">Title</label>
              <input id="title" className="note-title" placeholder="Untitled" defaultValue={current.title}
                onBlur={(e) => { if (e.target.value !== current.title) rename(current, e.target.value) }}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
              <p className="note-dates">Planted {day(current.createdAt)} · Last tended {day(current.updatedAt)}</p>
              <Tags note={current} onChange={(tags) => save({ ...current, tags })} />
              <NoteEditor
                noteKey={current.key}
                content={current.content}
                linkItems={linkItems}
                resolveLink={resolveLink}
                onChange={(c) => onContent(current.key, c)}
                onOpenLink={openUri}
              />
              <Links
                uri={uriOf(current)}
                incoming={back.get(uriOf(current)) ?? []}
                outgoingNotes={outgoing(current).map((u) => byUri.get(u)).filter((n): n is Note => !!n && n.key !== current.key)}
                open={(n) => go({ kind: 'note', rkey: n.rkey })}
              />
              {!current.compostedAt ? (
                <p className="note-actions"><button type="button" className="btn-link" onClick={() => toCompost(current)}>Move to compost</button></p>
              ) : null}
            </article>
          ) : null}
        </main>
      </div>
    </div>
  )
}

function Tags({ note, onChange }: { note: Note; onChange: (tags: string[]) => void }) {
  return (
    <div className="note-tags">
      <label htmlFor="tags">Tags</label>
      <input id="tags" className="ipt tags-input" placeholder="garden, reading" defaultValue={note.tags.join(', ')}
        onBlur={(e) => {
          const tags = [...new Set(e.target.value.split(/[,\s]+/).map((t) => t.replace(/^#/, '').trim()).filter(Boolean))]
          if (tags.join(',') !== note.tags.join(',')) onChange(tags)
        }} />
    </div>
  )
}

function day(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

function Links({ uri, incoming, outgoingNotes, open }: { uri: string; incoming: Note[]; outgoingNotes: Note[]; open: (n: Note) => void }) {
  return (
    <section className="note-links" aria-label="Links">
      <div>
        <h2>Linked from</h2>
        {incoming.length ? (
          <ul>{incoming.map((n) => {
            const ctx = linkContext(n, uri)
            return (
              <li key={n.key}>
                <button type="button" className="btn-link" onClick={() => open(n)}>{n.title || 'Untitled'}</button>
                {ctx ? <span className="link-context">{ctx}</span> : null}
              </li>
            )
          })}</ul>
        ) : <p className="muted">No note links here yet.</p>}
      </div>
      <div>
        <h2>Links to</h2>
        {outgoingNotes.length ? (
          <ul>{outgoingNotes.map((n) => <li key={n.key}><button type="button" className="btn-link" onClick={() => open(n)}>{n.title || 'Untitled'}</button></li>)}</ul>
        ) : <p className="muted">This note links to no other note. Type [[ in the text to add one.</p>}
      </div>
    </section>
  )
}

function Home({ notes, open, create }: { notes: Note[]; open: (n: Note) => void; create: () => void }) {
  const toWrite = notes.filter(isEmpty).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const touched = notes.filter((n) => !isEmpty(n) && n.updatedAt.slice(0, 10) === today())
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  return (
    <section className="home">
      <h1>Today</h1>
      <h2>Notes waiting to be written</h2>
      {toWrite.length ? (
        <ul>{toWrite.map((n) => <li key={n.key}><button type="button" className="btn-link" onClick={() => open(n)}>{n.title || 'Untitled'}</button></li>)}</ul>
      ) : <p className="muted">None. A link to a new title makes one.</p>}
      <h2>Touched today</h2>
      {touched.length ? (
        <ul>{touched.map((n) => <li key={n.key}><button type="button" className="btn-link" onClick={() => open(n)}>{n.title || 'Untitled'}</button></li>)}</ul>
      ) : <p className="muted">Nothing yet. <button type="button" className="btn-link" onClick={create}>Start a note</button></p>}
      <p className="home-end">That&apos;s all for today.</p>
      {notes.length ? (
        <details className="home-all">
          <summary>Every note, by title ({notes.length})</summary>
          <ul>{[...notes].sort((a, b) => (a.title || '\uffff').localeCompare(b.title || '\uffff')).map((n) => (
            <li key={n.key}><button type="button" className="btn-link" onClick={() => open(n)}>{n.title || 'Untitled'}</button>
              {n.tags.length ? <span className="muted"> {n.tags.map((t) => '#' + t).join(' ')}</span> : null}</li>
          ))}</ul>
        </details>
      ) : null}
    </section>
  )
}

function Compost({ notes, restore, destroy }: { notes: Note[]; restore: (n: Note) => void; destroy: (n: Note) => void }) {
  return (
    <section className="home">
      <h1>Compost</h1>
      <p className="muted">Notes you moved here stay until you restore them or delete them for good.</p>
      {notes.length ? (
        <ul className="compost-list">
          {notes.map((n) => (
            <li key={n.key}>
              <span>{n.title || 'Untitled'}</span>
              <button type="button" className="btn-link" onClick={() => restore(n)}>Restore</button>
              <button type="button" className="btn-link danger" onClick={() => { if (confirm(`Delete "${n.title || 'Untitled'}" for good? This can't be undone.`)) destroy(n) }}>Delete for good</button>
            </li>
          ))}
        </ul>
      ) : <p className="muted">The compost is empty.</p>}
    </section>
  )
}
