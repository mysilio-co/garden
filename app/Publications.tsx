'use client'

import { useState } from 'react'
import { checkPublication, rkeyOf, type NewPublication, type Publication } from '@/lib/publish'
import type { Note } from '@/lib/store'
import { btn, textLink } from './legacy/buttons'

type Writer = { allowed: boolean | null; ask: () => void }

export function PublicationsView({ pubs, notesIn, open, create, writer }: {
  pubs: Publication[] | null; notesIn: (p: Publication) => Note[]; open: (rkey: string) => void
  create: (p: NewPublication) => Promise<void>; writer: Writer
}) {
  const [adding, setAdding] = useState(false)
  return (
    <section className="home">
      <h1 id="view-heading" tabIndex={-1}>Publications</h1>
      {pubs === null ? <p className="muted">Reading your publications…</p> : null}
      {pubs && pubs.length === 0 && !adding ? <p className="muted">No publications yet.</p> : null}
      {pubs && pubs.length ? (
        <ul className="pub-list">
          {pubs.map((p) => (
            <li key={p.uri}>
              <button type="button" className={`${textLink} pub-name font-semibold`} onClick={() => open(rkeyOf(p.uri))}>{p.name || p.url}</button>
              <span className="muted"> {p.url} · {count(notesIn(p).length)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {adding ? (
        <PublicationForm title="New publication" submit="Create" writer={writer}
          onCancel={() => setAdding(false)} onSave={async (p) => { await create(p); setAdding(false) }} />
      ) : (
        <p><button type="button" className={btn('primary')} onClick={() => setAdding(true)}>New publication</button></p>
      )}
    </section>
  )
}

export function PublicationView({ pub, notes, openNote, save, writer }: {
  pub: Publication | undefined; notes: Note[]; openNote: (n: Note) => void
  save: (p: NewPublication) => Promise<void>; writer: Writer
}) {
  const [editing, setEditing] = useState(false)
  if (!pub) return <section className="home"><h1 id="view-heading" tabIndex={-1}>Publication</h1><p className="muted">Not found among your publications.</p></section>
  return (
    <section className="home">
      <h1 id="view-heading" tabIndex={-1}>{pub.name || 'Untitled publication'}</h1>
      {editing ? (
        <PublicationForm title="Edit the publication" submit="Save" writer={writer}
          initial={{ name: pub.name, url: pub.url, description: pub.description ?? '' }}
          onCancel={() => setEditing(false)} onSave={async (p) => { await save(p); setEditing(false) }} />
      ) : (
        <>
          <p><span className="muted">Web address:</span> {pub.url}</p>
          {pub.description ? <p>{pub.description}</p> : null}
          <p><button type="button" className={btn()} onClick={() => setEditing(true)}>Edit name, address or description</button></p>
        </>
      )}
      <h2>Notes in it</h2>
      {notes.length ? (
        <ul>{notes.map((n) => <li key={n.key}><button type="button" className={textLink} onClick={() => openNote(n)}>{n.title || 'Untitled'}</button></li>)}</ul>
      ) : <p className="muted">None yet.</p>}
    </section>
  )
}

export function AutomationsView({ pubs }: { pubs: Publication[] | null }) {
  return (
    <section className="home">
      <h1 id="view-heading" tabIndex={-1}>Automations</h1>
      {pubs && pubs.length ? (
        <ul className="flow-list">
          {pubs.map((p) => (
            <li key={p.uri}>
              <strong>Publish the site for {p.name || p.url}</strong>
              <span className="flow-state">Not running</span>
            </li>
          ))}
        </ul>
      ) : pubs ? <p className="muted">None yet.</p> : <p className="muted">Reading your publications…</p>}
    </section>
  )
}

function PublicationForm({ title, submit, initial, onSave, onCancel, writer }: {
  title: string; submit: string; initial?: NewPublication; onSave: (p: NewPublication) => Promise<void>; onCancel: () => void; writer: Writer
}) {
  const [draft, setDraft] = useState<NewPublication>(initial ?? { name: '', url: '', description: '' })
  const [state, setState] = useState<{ busy: boolean; error?: string }>({ busy: false })
  const problem = checkPublication(draft)
  if (writer.allowed === false) {
    return (
      <div className="pub-form">
        <h2>{title}</h2>
        <div className="flex flex-row flex-wrap gap-1">
          <button type="button" className={btn()} onClick={onCancel}>Cancel</button>
          <button type="button" className={btn('primary')} onClick={writer.ask}>Continue to your server</button>
        </div>
      </div>
    )
  }
  return (
    <form className="pub-form" onSubmit={async (e) => {
      e.preventDefault()
      if (problem || state.busy) return
      setState({ busy: true })
      try { await onSave(draft) } catch (err) { setState({ busy: false, error: err instanceof Error ? err.message : String(err) }) }
    }}>
      <h2>{title}</h2>
      <PublicationFields draft={draft} onDraft={setDraft} urlPlaceholder="https://example.com/blog" />
      {problem ? <p className="ipt-error-message" role="status">{problem}</p> : null}
      {state.error ? <p className="note-banner" role="alert">That didn&apos;t work: {state.error}</p> : null}
      <div className="flex flex-row flex-wrap gap-1">
        <button type="button" className={btn()} onClick={onCancel}>Cancel</button>
        <button type="submit" className={btn('primary', { disabled: !!problem || state.busy })} disabled={!!problem || state.busy}>{state.busy ? 'Writing…' : submit}</button>
      </div>
    </form>
  )
}

const count = (n: number) => (n === 1 ? '1 note' : `${n} notes`)

export function PublicationFields({ draft, onDraft, urlPlaceholder }: { draft: NewPublication; onDraft: (d: NewPublication) => void; urlPlaceholder: string }) {
  const row = (id: string, label: string, input: React.ReactNode) => (
    <div className="sm:grid sm:grid-cols-3 sm:gap-4 sm:items-start py-2">
      <label htmlFor={id} className="block text-sm font-medium text-gray-900 sm:pt-2.5">{label}</label>
      <div className="mt-1 sm:mt-0 sm:col-span-2 flex flex-col">{input}</div>
    </div>
  )
  return (
    <div className="pub-fields">
      {row('pub-name', 'Name', <input id="pub-name" className="ipt" value={draft.name} placeholder="Field notes" onChange={(e) => onDraft({ ...draft, name: e.target.value })} />)}
      {row('pub-url', 'Web address', <input id="pub-url" className="ipt" value={draft.url} placeholder={urlPlaceholder} inputMode="url" autoCapitalize="none" spellCheck={false} onChange={(e) => onDraft({ ...draft, url: e.target.value })} />)}
      {row('pub-description', 'Description, if you like', <input id="pub-description" className="ipt" value={draft.description ?? ''} onChange={(e) => onDraft({ ...draft, description: e.target.value })} />)}
    </div>
  )
}
