'use client'

// Publications and Automations, the garden's other two sections. A publication is a set of the person's
// published notes, with the web address where its site will be. Its site, and the flow that publishes it,
// come later: these pages say so and run nothing. A publication is written to the account only when the
// person presses Create or Save.
import { useState } from 'react'
import { checkPublication, rkeyOf, type NewPublication, type Publication } from '@/lib/publish'
import type { Note } from '@/lib/store'

type Writer = { allowed: boolean | null; ask: () => void }

export function PublicationsView({ pubs, notesIn, open, create, writer }: {
  pubs: Publication[] | null; notesIn: (p: Publication) => Note[]; open: (rkey: string) => void
  create: (p: NewPublication) => Promise<void>; writer: Writer
}) {
  const [adding, setAdding] = useState(false)
  return (
    <section className="home">
      <h1 id="view-heading" tabIndex={-1}>Publications</h1>
      <p>A publication is a set of your published notes, with the web address where its site will be. Each note you publish goes into one.</p>
      {pubs === null ? <p className="muted">Reading your publications…</p> : null}
      {pubs && pubs.length === 0 && !adding ? <p className="muted">You have no publications yet. Your first Publish makes one, or you can make one here.</p> : null}
      {pubs && pubs.length ? (
        <ul className="pub-list">
          {pubs.map((p) => (
            <li key={p.uri}>
              <button type="button" className="btn-link pub-name" onClick={() => open(rkeyOf(p.uri))}>{p.name || p.url}</button>
              <span className="muted"> {p.url} · {count(notesIn(p).length)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {adding ? (
        <PublicationForm title="New publication" submit="Create" writer={writer}
          onCancel={() => setAdding(false)} onSave={async (p) => { await create(p); setAdding(false) }} />
      ) : (
        <p><button type="button" className="btn-publish" onClick={() => setAdding(true)}>New publication</button></p>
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
          <p><button type="button" className="btn-link" onClick={() => setEditing(true)}>Edit name, address or description</button></p>
        </>
      )}
      <h2>Notes in it</h2>
      {notes.length ? (
        <ul>{notes.map((n) => <li key={n.key}><button type="button" className="btn-link" onClick={() => openNote(n)}>{n.title || 'Untitled'}</button></li>)}</ul>
      ) : <p className="muted">None from this garden yet. Publish a note and choose this publication.</p>}
      <h2>Its site</h2>
      <p className="muted">Not set up yet. When it is, Garden builds a website at {pub.url} from the notes in {pub.name || 'this publication'}, and the flow that publishes it appears under Automations.</p>
    </section>
  )
}

export function AutomationsView({ pubs }: { pubs: Publication[] | null }) {
  return (
    <section className="home">
      <h1 id="view-heading" tabIndex={-1}>Automations</h1>
      <p>Each publication&apos;s site will have a flow here that builds and publishes it. None is set up yet, and nothing here runs.</p>
      {pubs && pubs.length ? (
        <ul className="flow-list">
          {pubs.map((p) => (
            <li key={p.uri}>
              <strong>Publish the site for {p.name || p.url}</strong>
              <span className="flow-state">Not running</span>
              <p className="muted">Builds the site at {p.url} from the notes in {p.name || 'this publication'}. It is set up from the publication&apos;s page, once sites arrive.</p>
            </li>
          ))}
        </ul>
      ) : pubs ? <p className="muted">You have no publications yet, so there is no site to publish.</p> : <p className="muted">Reading your publications…</p>}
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
        <p>To write a publication, your server needs to let Garden write your publications (<code>site.standard.publication</code>) and the notes in them (<code>site.standard.document</code>). Nothing else. Your server will ask you, and nothing is written until you press {submit}.</p>
        <div className="dialog-actions">
          <button type="button" className="btn-publish" onClick={writer.ask}>Continue to your server</button>
          <button type="button" className="btn-link" onClick={onCancel}>Cancel</button>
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
      <label>Name <input className="ipt" value={draft.name} placeholder="Field notes" onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
      <label>Web address <input className="ipt" value={draft.url} placeholder="https://example.com/blog" inputMode="url" autoCapitalize="none" spellCheck={false} onChange={(e) => setDraft({ ...draft, url: e.target.value })} /></label>
      <label>Description, if you like <input className="ipt" value={draft.description ?? ''} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
      {problem ? <p className="muted" role="status">{problem}</p> : null}
      {state.error ? <p className="note-banner" role="alert">That didn&apos;t work: {state.error}</p> : null}
      <div className="dialog-actions">
        <button type="submit" className="btn-publish" disabled={!!problem || state.busy}>{state.busy ? 'Writing…' : submit}</button>
        <button type="button" className="btn-link" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}

const count = (n: number) => (n === 1 ? '1 note' : `${n} notes`)
