'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import NoteEditor from './NoteEditor'
import { BookOpenIcon, HomeIcon, LightningBoltIcon } from '@heroicons/react/outline'
import LeftNavLayout, { NewButton, type NavItem } from './legacy/LeftNavLayout'
import Search from './legacy/Search'
import { AutomationsView, PublicationView, PublicationsView } from './Publications'
import { contentText, type Content } from '@/lib/leaflet'
import { backlinkIndex, linkContext, outgoing, renameLinkText, uriOf } from '@/lib/links'
import { deleteNote, listNotes, newNote, putNote, putNotes, type Note } from '@/lib/store'
import { ChangedElsewhere, ensureGarden, listGarden, removeFromGarden, saveToGarden, SpaceError } from '@/lib/space'
import { mergeNotes, type PublishedState } from '@/lib/sync'
import { markServerWithoutSpaces } from '@/lib/scopes'
import { parseNoteUri } from '@/lib/tid'
import { fileName, noteToMarkdown } from '@/lib/markdown'
import { zip } from '@/lib/zip'
import { canPublish, checkPublication, createPublication, listPublications, postPath, publicationUri, publish, rkeyOf, unpublish, updatePublication, type NewPublication, type Publication } from '@/lib/publish'
import type { LinkItem } from '@/lib/extensions'
import type { OAuthSession } from '@/lib/oauth'

type View = { kind: 'home' } | { kind: 'note'; rkey: string } | { kind: 'compost' }
  | { kind: 'publications' } | { kind: 'publication'; rkey: string } | { kind: 'automations' }

// The left nav's three sections: the garden itself, the publications, and the automations.
type Section = 'garden' | 'publications' | 'automations'
const sectionOf = (v: View): Section =>
  v.kind === 'publications' || v.kind === 'publication' ? 'publications' : v.kind === 'automations' ? 'automations' : 'garden'

function readHash(): View {
  const h = typeof window === 'undefined' ? '' : window.location.hash
  const m = /^#\/note\/([a-z2-7]{13})$/.exec(h)
  if (m) return { kind: 'note', rkey: m[1] }
  const p = /^#\/publications\/([A-Za-z0-9._:~-]{1,512})$/.exec(h)
  if (p) return { kind: 'publication', rkey: p[1] }
  if (h === '#/compost') return { kind: 'compost' }
  if (h === '#/publications') return { kind: 'publications' }
  if (h === '#/automations') return { kind: 'automations' }
  return { kind: 'home' }
}
function hashOf(v: View): string {
  switch (v.kind) {
    case 'note': return `#/note/${v.rkey}`
    case 'compost': return '#/compost'
    case 'publications': return '#/publications'
    case 'publication': return `#/publications/${v.rkey}`
    case 'automations': return '#/automations'
    default: return '#/'
  }
}

const isEmpty = (n: Note) => contentText(n.content).trim() === ''
const today = () => new Date().toISOString().slice(0, 10)

const PENDING = 'garden:pending-publish'
// A page to return to after the server grants write access from Publications.
const PENDING_VIEW = 'garden:pending-view'

type Pub =
  | { step: 'ask-scope'; note: Note }
  // `choice` is an existing publication's AT address, or 'new' for the one described in `draft`.
  | { step: 'confirm'; note: Note; pubs: Publication[]; choice: string; draft: NewPublication; keepLinks: boolean }
  | { step: 'working'; note: Note; action?: 'unpublish' }
  | { step: 'done'; note: Note; uri: string; publication: string }
  | { step: 'unpublished'; note: Note }
  | { step: 'error'; note: Note; message: string }

// Where the garden's copy on the PDS stands, for the line under the sidebar.
type SyncState = 'reading' | 'saving' | 'saved' | 'offline' | 'needs-grant' | 'error' | 'browser-only'

export default function Garden({ session, handle, onSignOut, requestPublishScope, requestGardenScope, gardenOffered = true }: {
  session: OAuthSession; handle: string | null; onSignOut: () => void; requestPublishScope: () => void
  requestGardenScope: () => void
  gardenOffered?: boolean // false when the person's server refused the garden scope: notes stay in the browser
}) {
  const did = session.did
  const [notes, setNotes] = useState<Note[] | null>(null)
  const [view, setView] = useState<View>({ kind: 'home' })
  const [query, setQuery] = useState('')
  const notesRef = useRef<Note[]>([])
  notesRef.current = notes ?? []
  const saveTimer = useRef<Record<string, ReturnType<typeof setTimeout>>>({})

  const [pub, setPub] = useState<Pub | null>(null)
  const [storeError, setStoreError] = useState<string | null>(null)
  const [pubs, setPubs] = useState<Publication[] | null>(null)
  const [canWrite, setCanWrite] = useState<boolean | null>(null)

  const loadPubs = useCallback(() => listPublications(session).then(setPubs).catch(() => setPubs([])), [session])
  useEffect(() => {
    loadPubs()
    canPublish(session).then(setCanWrite)
    let back: string | null = null
    try { back = sessionStorage.getItem(PENDING_VIEW); sessionStorage.removeItem(PENDING_VIEW) } catch {}
    if (back) window.location.hash = back
  }, [session, loadPubs])

  const [sync, setSync] = useState<{ state: SyncState; message?: string }>({ state: gardenOffered ? 'reading' : 'browser-only' })
  // False from the moment the server shows it has no private gardens, without waiting for a reload.
  const offered = useRef(gardenOffered)
  const pushTimer = useRef<Record<string, ReturnType<typeof setTimeout>>>({})
  const failed = (e: unknown) => {
    // A server without the space calls at all answers 404 (or 501): it doesn't offer private gardens.
    if (e instanceof SpaceError && (e.status === 404 || e.status === 501 || e.code === 'MethodNotImplemented')) { offered.current = false; markServerWithoutSpaces(); setSync({ state: 'browser-only' }) }
    else if (e instanceof SpaceError && (e.code === 'ScopeMissingError' || e.status === 401 || e.status === 403)) setSync({ state: 'needs-grant' })
    else if (e instanceof TypeError) setSync({ state: 'offline' })
    else setSync({ state: 'error', message: e instanceof Error ? e.message : String(e) })
  }

  const [clash, setClash] = useState<string | null>(null)
  // Keys of notes kept only in this browser from before the garden, waiting for the person's word to move.
  const [held, setHeld] = useState<string[]>([])
  // Bumped when a note's words come from outside this browser (another browser's version), so an open
  // editor shows them instead of its own stale copy.
  const [outside, setOutside] = useState<Record<string, number>>({})
  const bump = useCallback((keys: string[]) => {
    if (keys.length) setOutside((o) => { const n = { ...o }; for (const k of keys) n[k] = (n[k] ?? 0) + 1; return n })
  }, [])

  // A note changed both here and elsewhere: the other version stays as the note, and this browser's goes
  // beside it as a new note, so nothing is lost and the person decides. Returns the copy, to be written.
  const keepBoth = useCallback((mine: Note, theirs: Note): Note => {
    // Numbered from the second: "<title> (this browser's version)", then "... version 2)", and so on.
    const taken = new Set(notesRef.current.map((x) => x.title))
    const base = mine.title || 'Untitled'
    let title = `${base} (this browser's version)`
    for (let i = 2; taken.has(title); i++) title = `${base} (this browser's version ${i})`
    const copy: Note = { ...newNote(did, title), content: mine.content, tags: mine.tags, inGarden: true }
    setNotes((prev) => [...(prev ?? []).map((x) => (x.key === theirs.key ? { ...x, ...theirs } : x)), copy])
    putNotes([theirs, copy])
    setClash(`"${theirs.title || 'Untitled'}" was changed elsewhere. Both versions are kept: this browser's is "${copy.title}".`)
    bump([theirs.key])
    return copy
  }, [did, bump])

  // Writes one note to the garden on the PDS and records that it did.
  const pushNote = useCallback(async (n: Note) => {
    setSync({ state: 'saving' })
    let wrote: { garden: 'main' | 'compost'; cid?: string }
    try {
      wrote = await saveToGarden(session, n)
    } catch (e) {
      if (!(e instanceof ChangedElsewhere)) throw e
      const latest = notesRef.current.find((x) => x.key === n.key) ?? n
      const copy = keepBoth(latest, { ...latest, ...e.remote })
      await saveToGarden(session, copy).then((w) => {
        const done = { ...copy, garden: w.garden, syncedAt: copy.updatedAt, ...(w.cid ? { cid: w.cid } : {}) }
        setNotes((prev) => (prev ?? []).map((x) => (x.key === copy.key ? done : x)))
        putNote(done)
      })
      setSync({ state: 'saved' })
      return
    }
    const latest = notesRef.current.find((x) => x.key === n.key)
    if (latest) {
      const same = latest.updatedAt === n.updatedAt
      const next = { ...latest, garden: wrote.garden, syncedAt: same ? n.updatedAt : latest.syncedAt, ...(wrote.cid ? { cid: wrote.cid } : {}) }
      setNotes((prev) => (prev ?? []).map((x) => (x.key === n.key ? next : x)))
      putNote(next)
    }
    setSync({ state: 'saved' })
  }, [session, keepBoth])

  // A moment after a change, so typing makes one write, not one per key.
  const pushSoon = useCallback((n: Note) => {
    // A note kept in the browser from before the garden stays there until the person moves it.
    if (!offered.current || (!n.inGarden && !n.syncedAt)) return
    clearTimeout(pushTimer.current[n.key])
    pushTimer.current[n.key] = setTimeout(() => {
      const latest = notesRef.current.find((x) => x.key === n.key)
      if (latest) pushNote(latest).catch(failed)
    }, 1200)
  }, [pushNote])

  // Reads the garden and the public repo, merges them with this browser's copy, and writes back what changed here.
  const syncAll = useCallback(async () => {
    if (!offered.current) return
    setSync({ state: 'reading' })
    try {
      // The default garden is made at first sign-in, if it isn't there yet.
      await ensureGarden(session, 'main')
      const [main, compost] = await Promise.all([
        listGarden(session, 'main').catch((e) => { if (e instanceof SpaceError && e.status === 400 && e.code !== 'ScopeMissingError') return []; throw e }),
        listGarden(session, 'compost').catch((e) => { if (e instanceof SpaceError && e.status === 400 && e.code !== 'ScopeMissingError') return []; throw e }),
      ])
      const published = await readPublished(session).catch(() => null)
      const local = await listNotes(did)
      const m = mergeNotes(local, [...main, ...compost], published)
      for (const d of m.dropped) deleteNote(d.key)
      putNotes(m.notes)
      setNotes(m.notes)
      const before = new Map(local.map((n) => [n.key, n.updatedAt]))
      bump(m.notes.filter((n) => before.has(n.key) && before.get(n.key) !== n.updatedAt).map((n) => n.key))
      setHeld(m.held.map((n) => n.key))
      for (const { mine, theirs } of m.clashes) await pushNote(keepBoth(mine, theirs))
      for (const n of m.push) await pushNote(n)
      setSync({ state: 'saved' })
    } catch (e) {
      failed(e)
    }
  }, [session, did, pushNote, bump])

  useEffect(() => {
    const back = () => { syncAll() }
    window.addEventListener('online', back)
    return () => window.removeEventListener('online', back)
  }, [syncAll])

  useEffect(() => {
    listNotes(did).then((ns) => {
      setNotes(ns)
      syncAll()
      // Back from the server after granting write access: reopen the dialog; nothing is written until Publish.
      let pending: string | null = null
      try { pending = sessionStorage.getItem(PENDING); sessionStorage.removeItem(PENDING) } catch {}
      const n = pending ? ns.find((x) => x.rkey === pending) : undefined
      if (n) { setView({ kind: 'note', rkey: n.rkey }); window.location.hash = `#/note/${n.rkey}`; startPublish(n) }
    }).catch((e: unknown) => setStoreError(e instanceof Error ? e.message : String(e)))
    const onHash = () => setView(readHash())
    onHash()
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [did])

  const focusAfter = useRef(false)
  const go = (v: View) => {
    // A note made with New note and left with no title and no text isn't kept.
    const leaving = view.kind === 'note' ? notesRef.current.find((n) => n.rkey === view.rkey) : undefined
    if (leaving && !leaving.title.trim() && isEmpty(leaving) && !leaving.publishedAt && !(v.kind === 'note' && v.rkey === leaving.rkey)) {
      setNotes((prev) => (prev ?? []).filter((x) => x.key !== leaving.key))
      deleteNote(leaving.key)
      if (leaving.garden) removeFromGarden(session, leaving.rkey, leaving.garden).catch(failed)
    }
    focusAfter.current = true
    window.location.hash = hashOf(v)
    setView(v)
  }

  // Focus follows navigation: a note's title, or the heading of Today or the compost.
  useEffect(() => {
    if (!focusAfter.current) return
    focusAfter.current = false
    const el = document.getElementById(view.kind === 'note' ? 'title' : 'view-heading')
    el?.focus()
  }, [view, notes === null])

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
    // A note made while the garden is on belongs in it from the start.
    const n = { ...newNote(did, title), ...(offered.current && sync.state !== 'browser-only' ? { inGarden: true } : {}) }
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
    pushSoon(next)
    return next
  }

  function onContent(key: string, content: Content) {
    const n = notesRef.current.find((x) => x.key === key)
    if (n) save({ ...n, content }, false)
  }

  const titleAtFocus = useRef<string | null>(null)

  function typeTitle(key: string, title: string) {
    const n = notesRef.current.find((x) => x.key === key)
    if (n && n.title !== title) save({ ...n, title }, false)
  }

  function rename(n: Note, title: string, old = n.title) {
    const latest = notesRef.current.find((x) => x.key === n.key) ?? n
    const renamed = save({ ...latest, title })
    if (!old || old === title) return
    const uri = uriOf(renamed)
    const changed: Note[] = []
    for (const other of notesRef.current) {
      if (other.key === n.key) continue
      const c = renameLinkText(other.content, uri, old, title)
      if (c) changed.push({ ...other, content: c, updatedAt: new Date().toISOString() })
    }
    if (changed.length) { replace(changed); putNotes(changed); changed.forEach(pushSoon) }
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

  async function startPublish(n: Note) {
    if (!(await canPublish(session))) { setPub({ step: 'ask-scope', note: n }); return }
    let pubs: Publication[] = []
    try { pubs = await listPublications(session) } catch {}
    // A note published before goes back to its publication. A note published by an earlier build with only a
    // web address (a bare document) has none, so it goes to the person's first publication, or a new one.
    const was = n.publishedSite && publicationUri(n.publishedSite)
    const choice = (was && pubs.some((p) => p.uri === was) ? was : pubs[0]?.uri) ?? 'new'
    setPub({ step: 'confirm', note: n, pubs, choice, draft: { name: '', url: '', description: '' }, keepLinks: false })
  }

  function askScope(n: Note) {
    try { sessionStorage.setItem(PENDING, n.rkey) } catch {}
    requestPublishScope()
  }

  async function doPublish(n: Note, choice: string, draft: NewPublication, keepLinks: boolean, chosenName = '') {
    setPub({ step: 'working', note: n })
    try {
      // The publication is written first, and only now, on the person's click.
      const publication = choice === 'new' ? await createPublication(session, draft) : null
      const site = publication ? publication.uri : choice
      const name = publication ? publication.name : chosenName
      const latest = notesRef.current.find((x) => x.key === n.key) ?? n
      // Links to notes that aren't published become plain text, unless the person chose to keep them.
      const unlink = new Set(keepLinks ? [] : outgoing(latest).filter((u) => { const t = byUri.get(u); return !t || !t.publishedAt }))
      // A post's address comes from its title at first publish, and stays through renames.
      const taken = new Set(notesRef.current.filter((x) => x.key !== latest.key && x.publishedSite === site && x.publishedPath).map((x) => x.publishedPath!))
      const addressed = { ...latest, publishedPath: postPath(latest, taken) }
      const r = await publish(session, addressed, site, unlink)
      const next = { ...addressed, publishedAt: latest.publishedAt ?? r.at, publishedSite: site, publishedUpdatedAt: latest.updatedAt }
      replace([next]); putNote(next)
      setPub({ step: 'done', note: next, uri: r.uri, publication: name })
      if (publication) loadPubs()
    } catch (e) {
      setPub({ step: 'error', note: n, message: e instanceof Error ? e.message : String(e) })
    }
  }

  async function doUnpublish(n: Note) {
    if (!(await canPublish(session))) { setPub({ step: 'ask-scope', note: n }); return }
    if (!confirm(`Remove "${n.title || 'Untitled'}" from your account? Copies other apps already made may stay.`)) return
    setPub({ step: 'working', note: n, action: 'unpublish' })
    try {
      await unpublish(session, n)
      const { publishedAt: _a, publishedSite: _b, publishedUpdatedAt: _c, ...rest } = n
      const next = rest as Note
      replace([next]); putNote(next)
      setPub({ step: 'unpublished', note: next })
    } catch (e) {
      setPub({ step: 'error', note: n, message: e instanceof Error ? e.message : String(e) })
    }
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
    clearTimeout(pushTimer.current[n.key])
    removeFromGarden(session, n.rkey, n.garden ?? 'compost').catch(failed)
    setTimeout(() => document.getElementById('view-heading')?.focus(), 0)
  }

  // The person's click: the notes kept only in this browser go into the garden.
  async function moveHeld() {
    const keys = new Set(held)
    setHeld([])
    const moving = notesRef.current.filter((n) => keys.has(n.key)).map((n) => ({ ...n, inGarden: true }))
    replace(moving); putNotes(moving)
    try { for (const n of moving) await pushNote(n) } catch (e) { failed(e) }
  }

  const notesIn = (p: Publication) => live.filter((n) => n.publishedAt && n.publishedSite === p.uri)
  const writer = {
    allowed: canWrite,
    ask: () => { try { sessionStorage.setItem(PENDING_VIEW, window.location.hash) } catch {} requestPublishScope() },
  }
  const section = sectionOf(view)
  const q = query.trim().toLowerCase()
  const listed = live
    .filter((n) => {
      if (!q) return true
      if (q.startsWith('#')) return n.tags.some((t) => t.toLowerCase() === q.slice(1))
      return n.title.toLowerCase().includes(q) || contentText(n.content).toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q))
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

  const pageTitle =
    view.kind === 'note' ? (current?.title || 'Untitled')
      : view.kind === 'compost' ? 'Compost'
      : view.kind === 'publications' ? 'Publications'
      : view.kind === 'publication' ? (pubs?.find((p) => rkeyOf(p.uri) === view.rkey)?.name || 'Publication')
      : view.kind === 'automations' ? 'Automations'
      : 'Today'
  const navigation: NavItem[] = [
    { name: 'Gardens', icon: HomeIcon, current: section === 'garden', onClick: () => go({ kind: 'home' }) },
    { name: 'Publications', icon: BookOpenIcon, current: section === 'publications', onClick: () => go({ kind: 'publications' }) },
    { name: 'Automations', icon: LightningBoltIcon, current: section === 'automations', onClick: () => go({ kind: 'automations' }) },
  ]
  const sideNote = 'side-note text-xs text-gray-200 mt-3'
  const below = (
    <>
      {section === 'garden' ? (
        <nav className="side-garden" aria-label="Notes">
          <ul className="side-list space-y-1">
            <li><button type="button" className={`side-link group flex items-center justify-between gap-2 w-full text-left px-2 py-1 text-sm font-medium rounded-md ${view.kind === 'home' ? 'active bg-gray-400 text-gray-200' : 'text-gray-200 hover:bg-gray-50 hover:text-gray-900'}`} onClick={() => go({ kind: 'home' })}>Today</button></li>
            {listed.map((n) => (
              <li key={n.key}>
                <button type="button" className={`side-link group flex items-center justify-between gap-2 w-full text-left px-2 py-1 text-sm font-medium rounded-md ${current?.key === n.key ? 'active bg-gray-400 text-gray-200' : 'text-gray-200 hover:bg-gray-50 hover:text-gray-900'}`}
                  onClick={() => go({ kind: 'note', rkey: n.rkey })}>
                  <span className="truncate">{n.title || <span className="untitled italic">Untitled</span>}</span>
                  {isEmpty(n) && n.title.trim() ? <span className="side-badge text-xs text-gray-300 whitespace-nowrap">to write</span> : null}
                </button>
              </li>
            ))}
            {notes && q && listed.length === 0 ? <li className="side-none px-2 py-1 text-sm text-gray-200">No notes match.</li> : null}
          </ul>
          <div className="mt-2 space-y-1">
            <button type="button" className={`side-link group flex items-center justify-between gap-2 w-full text-left px-2 py-1 text-sm font-medium rounded-md ${view.kind === 'compost' ? 'active bg-gray-400 text-gray-200' : 'text-gray-200 hover:bg-gray-50 hover:text-gray-900'}`} onClick={() => go({ kind: 'compost' })}>
              Compost ({compost.length})
            </button>
            <button type="button" className={`side-link group flex items-center justify-between gap-2 w-full text-left px-2 py-1 text-sm font-medium rounded-md ${false ? 'active bg-gray-400 text-gray-200' : 'text-gray-200 hover:bg-gray-50 hover:text-gray-900'}`} onClick={exportAll} disabled={!notes?.length}>Export as markdown (.zip)</button>
          </div>
          <p className={sideNote}>{gardenOffered && sync.state !== 'browser-only'
            ? 'Notes live in your private garden on your own server, readable by you alone, with a copy in this browser so it opens offline. Only Publish puts a note in public.'
            : 'Notes are kept in this browser. Only Publish puts a note in public.'}</p>
          <SyncLine sync={sync} grant={requestGardenScope} />
          {held.length && sync.state !== 'browser-only' && sync.state !== 'needs-grant' ? (
            <div className={`${sideNote} held-line`}>
              <p className="text-xs">{held.length === 1 ? '1 note is' : `${held.length} notes are`} kept only in this browser, from before your garden. Moving puts a copy of {held.length === 1 ? 'it' : 'each'} in your private garden on your server, readable by you alone. Nothing moves until you press the button.</p>
              <button type="button" className="underline text-white" onClick={moveHeld}>Move {held.length === 1 ? 'it' : 'them'} to your garden</button>
            </div>
          ) : null}
          {clash ? <p className={`${sideNote} clash-line`} role="alert">{clash} <button type="button" className="underline text-white" onClick={() => setClash(null)}>OK</button></p> : null}
        </nav>
      ) : null}
      {section === 'publications' ? (
        <nav className="side-garden" aria-label="Publications">
          <ul className="side-list space-y-1">
            <li><button type="button" className={`side-link group flex items-center justify-between gap-2 w-full text-left px-2 py-1 text-sm font-medium rounded-md ${view.kind === 'publications' ? 'active bg-gray-400 text-gray-200' : 'text-gray-200 hover:bg-gray-50 hover:text-gray-900'}`} onClick={() => go({ kind: 'publications' })}>All publications</button></li>
            {(pubs ?? []).map((p) => (
              <li key={p.uri}><button type="button" className={`side-link group flex items-center justify-between gap-2 w-full text-left px-2 py-1 text-sm font-medium rounded-md ${view.kind === 'publication' && view.rkey === rkeyOf(p.uri) ? 'active bg-gray-400 text-gray-200' : 'text-gray-200 hover:bg-gray-50 hover:text-gray-900'}`}
                onClick={() => go({ kind: 'publication', rkey: rkeyOf(p.uri) })}>{p.name || p.url}</button></li>
            ))}
          </ul>
          <p className={sideNote}>Publications live on your account. Garden writes one only when you press Create, Save or Publish.</p>
        </nav>
      ) : null}
      {section === 'automations' ? (
        <p className={sideNote}>Automations will run the flows your publications set up. Nothing runs yet.</p>
      ) : null}
    </>
  )

  return (
    <LeftNavLayout navigation={navigation} below={below} pageTitle={pageTitle} name={`@${handle ?? did}`} logout={onSignOut}
      onHome={() => go({ kind: 'home' })}
      actions={<>
        <Search search={query} setSearch={setQuery} results={q ? listed.map((n) => ({ key: n.key, title: n.title || 'Untitled' })) : []}
          onSelect={(r) => { const n = listed.find((x) => x.key === r.key); if (n) { setQuery(''); go({ kind: 'note', rkey: n.rkey }) } }} />
        <NewButton onClick={() => go({ kind: 'note', rkey: create().rkey })} />
      </>}>
          {notes === null && !storeError ? <p>Opening your garden…</p> : null}
          {storeError ? (
            <p className="note-banner">This browser won&apos;t let Garden keep notes ({storeError}). A private window often blocks it; try a normal window.</p>
          ) : null}
          {notes && view.kind === 'home' ? (
            <Home notes={live} open={(n) => go({ kind: 'note', rkey: n.rkey })} create={() => go({ kind: 'note', rkey: create().rkey })} />
          ) : null}
          {view.kind === 'publications' ? (
            <PublicationsView pubs={pubs} notesIn={notesIn} writer={writer} open={(rkey) => go({ kind: 'publication', rkey })}
              create={async (p) => { const made = await createPublication(session, p); await loadPubs(); go({ kind: 'publication', rkey: rkeyOf(made.uri) }) }} />
          ) : null}
          {view.kind === 'publication' ? (() => {
            const shown = pubs?.find((p) => rkeyOf(p.uri) === view.rkey)
            return (
              <PublicationView key={view.rkey} pub={shown} notes={shown ? notesIn(shown) : []} writer={writer}
                openNote={(n) => go({ kind: 'note', rkey: n.rkey })}
                save={async (p) => { if (shown) { await updatePublication(session, shown, p); await loadPubs() } }} />
            )
          })() : null}
          {view.kind === 'automations' ? <AutomationsView pubs={pubs} /> : null}
          {notes && view.kind === 'compost' ? (
            <Compost notes={compost} restore={restore} destroy={destroy} />
          ) : null}
          {notes && view.kind === 'note' && !current ? <p>That note isn&apos;t in this browser.</p> : null}
          {current ? (
            <article className="note" key={`${current.key}:${outside[current.key] ?? 0}`}>
              {current.compostedAt ? (
                <p className="note-banner">This note is in the compost. <button type="button" className="btn-link" onClick={() => restore(current)}>Restore it</button></p>
              ) : null}
              <label className="visually-hidden" htmlFor="title">Title</label>
              <input id="title" className="note-title" placeholder="Untitled" defaultValue={current.title}
                onFocus={() => { titleAtFocus.current = current.title }}
                onChange={(e) => typeTitle(current.key, e.target.value)}
                onBlur={(e) => {
                  const old = titleAtFocus.current ?? current.title
                  titleAtFocus.current = null
                  if (e.target.value !== old) rename(current, e.target.value, old)
                }}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return
                  e.preventDefault()
                  // Enter goes on into the note's text; leaving the title saves a rename (onBlur).
                  const body = document.querySelector<HTMLElement>('.note-editor .ProseMirror, .ProseMirror')
                  if (body) body.focus(); else (e.target as HTMLInputElement).blur()
                }} />
              <p className="note-dates">
                Planted {day(current.createdAt)} · Last tended {day(current.updatedAt)}
                {current.publishedAt ? (
                  <> · <strong className="pub-state">{current.publishedUpdatedAt === current.updatedAt ? 'Published' : 'Published, edited since'}</strong></>
                ) : null}
              </p>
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
                <p className="note-actions">
                  <button type="button" className="btn-publish" onClick={() => startPublish(current)}>
                    {current.publishedAt ? 'Publish again' : 'Publish…'}
                  </button>
                  {current.publishedAt ? <button type="button" className="btn-link" onClick={() => doUnpublish(current)}>Unpublish</button> : null}
                  <button type="button" className="btn-link" onClick={() => toCompost(current)}>Move to compost</button>
                </p>
              ) : null}
            </article>
          ) : null}
      {pub ? (
        <PublishDialog
          pub={pub}
          handle={handle ?? did}
          unpublishedLinks={outgoing(pub.note).map((u) => byUri.get(u)).filter((n): n is Note => !!n && !n.publishedAt && n.key !== pub.note.key)}
          onClose={() => setPub(null)}
          onAskScope={() => askScope(pub.note)}
          onChoice={(choice) => pub.step === 'confirm' && setPub({ ...pub, choice })}
          onDraft={(draft) => pub.step === 'confirm' && setPub({ ...pub, choice: 'new', draft })}
          onPublish={() => pub.step === 'confirm' && doPublish(pub.note, pub.choice, pub.draft, pub.keepLinks, pub.pubs.find((p) => p.uri === pub.choice)?.name)}
          onKeepLinks={(keep) => pub.step === 'confirm' && setPub({ ...pub, keepLinks: keep })}
        />
      ) : null}
    </LeftNavLayout>
  )
}

function PublishDialog({ pub, handle, unpublishedLinks, onClose, onAskScope, onChoice, onDraft, onPublish, onKeepLinks }: {
  pub: Pub; handle: string; unpublishedLinks: Note[]; onClose: () => void; onAskScope: () => void
  onChoice: (uri: string) => void; onDraft: (d: NewPublication) => void; onPublish: () => void; onKeepLinks: (keep: boolean) => void
}) {
  const problem = pub.step === 'confirm' && pub.choice === 'new' ? checkPublication(pub.draft) : null
  const removing = pub.step === 'unpublished' || (pub.step === 'working' && pub.action === 'unpublish')
  // Focus starts on Cancel, so Enter alone never publishes, without scrolling the dialog down to it:
  // on a short screen the dialog opens at its top.
  const box = useRef<HTMLDivElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (pub.step !== 'confirm') return
    cancel.current?.focus({ preventScroll: true })
    box.current?.scrollTo({ top: 0 })
  }, [pub.step])
  const title = pub.note.title || 'Untitled'
  return (
    <div className="dialog-backdrop" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="dialog" ref={box} role="dialog" aria-modal="true" aria-labelledby="pub-title"
        onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}>
        <h2 id="pub-title">{removing ? 'Unpublish' : 'Publish'} &ldquo;{title}&rdquo;</h2>
        {pub.step === 'ask-scope' ? (
          <>
            <p>To publish, your server needs to let Garden write two kinds of record to your account: your publication (<code>site.standard.publication</code>) and the notes you publish in it (<code>site.standard.document</code>). Nothing else.</p>
            <p>Your server will ask you. When you come back, this dialog opens again and nothing is published until you press Publish.</p>
            <div className="dialog-actions">
              <button type="button" className="btn-publish" autoFocus onClick={onAskScope}>Continue to your server</button>
              <button type="button" className="btn-link" onClick={onClose}>Cancel</button>
            </div>
          </>
        ) : null}
        {pub.step === 'confirm' ? (
          <>
            <p>This writes the note to <strong>@{handle}</strong> as a public record in a publication. Anyone can read it, and apps that read Standard.site records, such as leaflet.pub, can show it.</p>
            <fieldset className="dialog-sites">
              <legend>Publication</legend>
              {pub.pubs.map((p) => (
                <label key={p.uri}><input type="radio" name="publication" checked={pub.choice === p.uri} onChange={() => onChoice(p.uri)} /> {p.name || p.url} <span className="muted">{p.url}</span></label>
              ))}
              <label><input type="radio" name="publication" checked={pub.choice === 'new'} onChange={() => onChoice('new')} /> {pub.pubs.length ? 'A new publication' : 'Name your publication'}</label>
              {pub.choice === 'new' ? (
                <div className="dialog-new-pub">
                  <label>Name <input className="ipt" value={pub.draft.name} placeholder="Field notes" onChange={(e) => onDraft({ ...pub.draft, name: e.target.value })} /></label>
                  <label>Web address <input className="ipt" value={pub.draft.url} placeholder={`https://${handle}`} inputMode="url" autoCapitalize="none" spellCheck={false} onChange={(e) => onDraft({ ...pub.draft, url: e.target.value })} /></label>
                  <label>Description, if you like <input className="ipt" value={pub.draft.description ?? ''} onChange={(e) => onDraft({ ...pub.draft, description: e.target.value })} /></label>
                  <p className="muted">The web address is where the publication's site will be. Garden writes the publication to your account when you press Publish, not before.</p>
                </div>
              ) : null}
            </fieldset>
            {unpublishedLinks.length ? (
              <fieldset className="dialog-sites dialog-warn">
                <legend>It links to notes that aren&apos;t published: {unpublishedLinks.map((n) => n.title || 'Untitled').join(', ')}</legend>
                <label><input type="radio" name="links" checked={!pub.keepLinks} onChange={() => onKeepLinks(false)} /> Publish those links as plain text: the words stay, with no address</label>
                <label><input type="radio" name="links" checked={pub.keepLinks} onChange={() => onKeepLinks(true)} /> Keep them as links. The public record names each note&apos;s address, and the link works once that note is published</label>
              </fieldset>
            ) : null}
            {problem ? <p className="muted" role="status">{problem}</p> : null}
            <div className="dialog-actions">
              <button type="button" className="btn-publish" disabled={!!problem || (pub.choice !== 'new' && !publicationUri(pub.choice))} onClick={onPublish}>Publish</button>
              <button type="button" className="btn-link" ref={cancel} onClick={onClose}>Cancel</button>
            </div>
          </>
        ) : null}
        {pub.step === 'working' ? <p>Writing to your account…</p> : null}
        {pub.step === 'done' ? (
          <>
            <p>Published{pub.publication ? <> in <strong>{pub.publication}</strong></> : null}. The record is <code className="wrap">{pub.uri}</code>.</p>
            <div className="dialog-actions"><button type="button" className="btn-publish" autoFocus onClick={onClose}>Done</button></div>
          </>
        ) : null}
        {pub.step === 'unpublished' ? (
          <>
            <p>Removed from your account. The note stays here in your garden.</p>
            <div className="dialog-actions"><button type="button" className="btn-publish" autoFocus onClick={onClose}>Done</button></div>
          </>
        ) : null}
        {pub.step === 'error' ? (
          <>
            <p>That didn&apos;t work: {pub.message}</p>
            <div className="dialog-actions"><button type="button" className="btn-publish" autoFocus onClick={onClose}>Close</button></div>
          </>
        ) : null}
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
  if (!notes.length) {
    return (
      <section className="home">
        <h1 id="view-heading" tabIndex={-1}>Your garden</h1>
        <p>Nothing planted yet. A note can be a thought, a quote, a question; it can stay rough.</p>
        <p>Type <code>[[</code> in a note to link another, by title. A title that doesn&apos;t exist yet becomes a note waiting to be written, and every note lists the notes that link to it.</p>
        <p>When a note is ready, Publish puts it on your own account, where apps like leaflet.pub can show it.</p>
        <p><button type="button" className="btn-publish" onClick={create}>Plant the first note</button></p>
      </section>
    )
  }
  const toWrite = notes.filter((n) => isEmpty(n) && n.title.trim()).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const touched = notes.filter((n) => !isEmpty(n) && n.updatedAt.slice(0, 10) === today())
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  return (
    <section className="home">
      <h1 id="view-heading" tabIndex={-1}>Today</h1>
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
      <h1 id="view-heading" tabIndex={-1}>Compost</h1>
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

// What the public repo says about each published note: when, in which publication, at which address.
async function readPublished(session: OAuthSession): Promise<Map<string, PublishedState>> {
  const out = new Map<string, PublishedState>()
  let cursor: string | undefined
  do {
    const q = new URLSearchParams({ repo: session.did, collection: 'site.standard.document', limit: '100', ...(cursor ? { cursor } : {}) })
    const res = await session.fetchHandler(`/xrpc/com.atproto.repo.listRecords?${q}`, { method: 'GET' })
    if (!res.ok) throw new Error(`listRecords: ${res.status}`)
    const page = (await res.json()) as { cursor?: string; records: { uri: string; value: Record<string, unknown> }[] }
    for (const r of page.records) {
      const v = r.value
      if (typeof v.publishedAt === 'string' && typeof v.site === 'string')
        out.set(r.uri.split('/').pop()!, { publishedAt: v.publishedAt, site: v.site, ...(typeof v.path === 'string' ? { path: v.path } : {}) })
    }
    cursor = page.cursor
  } while (cursor)
  return out
}

function SyncLine({ sync, grant }: { sync: { state: SyncState; message?: string }; grant: () => void }) {
  const text: Record<SyncState, string> = {
    reading: 'Opening your garden…',
    saving: 'Saving to your garden…',
    saved: 'Saved to your garden.',
    offline: 'Offline. Changes are kept in this browser and saved to your garden when you are back online.',
    'needs-grant': 'Your server needs to let Garden keep your notes in your private garden.',
    error: `Couldn't reach your garden${sync.message ? `: ${sync.message}` : ''}. Changes are kept in this browser.`,
    'browser-only': "Your server doesn't offer private gardens yet, so your notes are kept in this browser.",
  }
  return (
    <p className="side-note sync-line text-xs text-gray-200 mt-2" role="status">
      {text[sync.state]}
      {sync.state === 'needs-grant' ? <> <button type="button" className="underline text-white" onClick={grant}>Continue to your server</button></> : null}
    </p>
  )
}
