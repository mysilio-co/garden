'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import NoteEditor from './NoteEditor'
import { HomeIcon } from '@heroicons/react/outline'
import LeftNavLayout, { NewButton, type NavItem } from './legacy/LeftNavLayout'
import GardenHeader from './legacy/GardenHeader'
import NoteHeader from './legacy/NoteHeader'
import Search from './legacy/Search'
import Modal from './legacy/Modal'
import Cards from './legacy/Cards'
import { ConnectionsPanel, WithConnections } from './legacy/Connections'
import { Loader } from './legacy/elements'
import { CoverImageButton, useObjectUrl } from './legacy/CoverImage'
import { btn, inlineLink, textLink } from './legacy/buttons'
import { TickCircle } from './legacy/icons'
import { AutomationsView, PublicationFields, PublicationView, PublicationsView } from './Publications'
import { listRepositories, PLC_DIRECTORY, publicFetch, RepositoriesView, RepositoryView } from './Repositories'
import { parseRepositoryHash, repositoryHash, type RepositoryRoute } from '@/lib/tangled-routes'
import { verifiedHandle, type Repository } from '@/lib/tangled'
import { contentText, type Content } from '@/lib/leaflet'
import { backlinkIndex, conceptNames, outgoing, renameLinkText, uriOf } from '@/lib/links'
import { deleteNote, listNotes, newNote, putNote, putNotes, type Note } from '@/lib/store'
import { ChangedElsewhere, ensureGarden, listGarden, mayUploadImages, readCover, readGardenRecord, removeFromGarden, saveGardenSettings, saveToGarden, SpaceError } from '@/lib/space'
import { gardenRecord, settingsOf, type SiteSettings } from '@/lib/garden-record'
import { mergeNotes, type PublishedState } from '@/lib/sync'
import { readAvatar } from '@/lib/profile'
import { grantsRepositories, markServerWithoutSpaces } from '@/lib/scopes'
import { parseNoteUri } from '@/lib/tid'
import { canPublish, checkPublication, createPublication, listPublications, postPath, publicationUri, publish, rkeyOf, unpublish, updatePublication, type NewPublication, type Publication } from '@/lib/publish'
import type { LinkItem } from '@/lib/extensions'
import { GardenBand, GardenSettings, WebsiteBuilder, grantNeeded, noSite, useAgentActs, type GardenMode, type GardenSite, type MemberWriter, type ProposalSource, type PublicationWriter, type RepositoryWriter, type SettingsSaver } from './GardenSite'
import { credentialReader, sessionTransport, type MemberReader } from '@/lib/chat'
import { createRepository, mergeChange, SITE_STARTER } from '@/lib/tangled-write'
import { branchHead, knotOf, listProposals, type Proposal } from '@/lib/proposals'
import { knotFiles, listPages } from '@/lib/preview'
import { HANDLE_RESOLVER, type OAuthSession } from '@/lib/oauth'

type View = { kind: 'home' } | { kind: 'today' } | { kind: 'note'; rkey: string } | { kind: 'title'; name: string } | { kind: 'compost' }
  | { kind: 'publications' } | { kind: 'publication'; rkey: string } | { kind: 'automations' }
  | { kind: 'repositories' } | { kind: 'repository'; route: RepositoryRoute }
  | { kind: 'website' } | { kind: 'garden-settings' }

type Section = 'garden' | 'publications' | 'repositories' | 'automations'
const sectionOf = (v: View): Section =>
  v.kind === 'publications' || v.kind === 'publication' ? 'publications'
    : v.kind === 'repositories' || v.kind === 'repository' ? 'repositories'
    : v.kind === 'automations' ? 'automations' : 'garden'

function readHash(): View {
  const h = typeof window === 'undefined' ? '' : window.location.hash
  const m = /^#\/note\/([a-z2-7]{13})$/.exec(h)
  if (m) return { kind: 'note', rkey: m[1] }
  const t = /^#\/title\/(.+)$/.exec(h)
  if (t) { try { return { kind: 'title', name: decodeURIComponent(t[1]) } } catch {} }
  const p = /^#\/publications\/([A-Za-z0-9._:~-]{1,512})$/.exec(h)
  if (p) return { kind: 'publication', rkey: p[1] }
  if (h === '#/compost') return { kind: 'compost' }
  if (h === '#/today') return { kind: 'today' }
  if (h === '#/publications') return { kind: 'publications' }
  if (h === '#/automations') return { kind: 'automations' }
  if (h === '#/website') return { kind: 'website' }
  if (h === '#/settings') return { kind: 'garden-settings' }
  const r = parseRepositoryHash(h)
  if (r === 'list') return { kind: 'repositories' }
  if (r) return { kind: 'repository', route: r }
  return { kind: 'home' }
}
function hashOf(v: View): string {
  switch (v.kind) {
    case 'note': return `#/note/${v.rkey}`
    case 'title': return `#/title/${encodeURIComponent(v.name)}`
    case 'compost': return '#/compost'
    case 'today': return '#/today'
    case 'publications': return '#/publications'
    case 'publication': return `#/publications/${v.rkey}`
    case 'automations': return '#/automations'
    case 'website': return '#/website'
    case 'garden-settings': return '#/settings'
    case 'repositories': return repositoryHash('list')
    case 'repository': return repositoryHash(v.route)
    default: return '#/'
  }
}

const unique = (ns: (Note | undefined)[]): Note[] => [...new Map(ns.filter((n): n is Note => !!n).map((n) => [n.key, n])).values()]

const isEmpty = (n: Note) => contentText(n.content).trim() === ''
const today = () => new Date().toISOString().slice(0, 10)

const PENDING = 'garden:pending-publish'
const PENDING_VIEW = 'garden:pending-view'
const PENDING_SETTINGS = 'garden:pending-settings'

type ExistingPublicationUri = string
type PublicationChoice = ExistingPublicationUri | 'new'

type Pub =
  | { step: 'ask-scope'; note: Note }
  | { step: 'confirm'; note: Note; pubs: Publication[]; choice: PublicationChoice; draftOfNewPublication: NewPublication; keepLinks: boolean }
  | { step: 'working'; note: Note; action?: 'unpublish' }
  | { step: 'done'; note: Note; uri: string; publication: string }
  | { step: 'unpublished'; note: Note }
  | { step: 'error'; note: Note; message: string }

type SyncState = 'reading' | 'saving' | 'saved' | 'offline' | 'needs-grant' | 'error' | 'browser-only'

export default function Garden({ session, handle, onSignOut, requestPublishScope, requestGardenScope, requestRepositoryScope, gardenOffered = true, chatMemberReader, approveProposal, siteStarter = SITE_STARTER }: {
  session: OAuthSession; handle: string | null; onSignOut: () => void; requestPublishScope: () => void
  requestGardenScope: () => void
  gardenOffered?: boolean
  chatMemberReader?: MemberReader
  approveProposal?: (p: Proposal, targetHead: string) => Promise<void>
  siteStarter?: string | null
  requestRepositoryScope?: () => void
}) {
  const did = session.did
  const [avatarImage, setAvatarImage] = useState<Blob | null>(null)
  useEffect(() => {
    let current = true
    readAvatar(session).then((image) => { if (current) setAvatarImage(image) })
    return () => { current = false }
  }, [session])
  const avatar = useObjectUrl(avatarImage ?? undefined)
  const [notes, setNotes] = useState<Note[] | null>(null)
  const [view, setView] = useState<View>({ kind: 'home' })
  const [query, setQuery] = useState('')
  const [panelOpen, setPanelOpen] = useState(false)
  const notesRef = useRef<Note[]>([])
  notesRef.current = notes ?? []
  const saveTimer = useRef<Record<string, ReturnType<typeof setTimeout>>>({})

  const [pub, setPub] = useState<Pub | null>(null)
  const [storeError, setStoreError] = useState<string | null>(null)
  const [pubs, setPubs] = useState<Publication[] | null>(null)
  const [site, setSite] = useState<GardenSite>(noSite)
  const [canManageRepos, setCanManageRepos] = useState<boolean | null>(null)
  const chatTransport = useMemo(() => (gardenOffered ? sessionTransport(session, chatMemberReader ?? credentialReader(session, PLC_DIRECTORY)) : null), [session, gardenOffered, chatMemberReader])
  useEffect(() => {
    if (!chatTransport) return
    chatTransport.members().then((members) => { if (members.length) setSite((s) => ({ ...s, agents: [...new Set([...s.agents, ...members])] })) }, () => {})
  }, [chatTransport])
  useEffect(() => {
    if (!gardenOffered) return
    let pending: SiteSettings | null = null
    try { pending = JSON.parse(sessionStorage.getItem(PENDING_SETTINGS) ?? 'null'); sessionStorage.removeItem(PENDING_SETTINGS) } catch {}
    readGardenRecord(session).then((r) => { if (r) setSite((s) => ({ ...s, ...settingsOf(r) })) }, () => {})
      .finally(() => { if (pending) setSite((s) => ({ ...s, ...settingsOf(gardenRecord(pending!, 'Personal', null)) })) })
  }, [session, gardenOffered])

  useEffect(() => {
    session.getTokenInfo(false).then((info) => setCanManageRepos(grantsRepositories(String(info.scope))), () => setCanManageRepos(false))
  }, [session])
  const [canWrite, setCanWrite] = useState<boolean | null>(null)

  const [repos, setRepos] = useState<{ state: 'loading' } | { state: 'ready'; value: Repository[] } | { state: 'failed'; message: string } | null>(null)
  const loadPubs = useCallback(() => listPublications(session).then(setPubs).catch(() => setPubs([])), [session])
  useEffect(() => {
    loadPubs()
    canPublish(session).then(setCanWrite)
    let back: string | null = null
    try { back = sessionStorage.getItem(PENDING_VIEW); sessionStorage.removeItem(PENDING_VIEW) } catch {}
    if (back) window.location.hash = back
  }, [session, loadPubs])

  const [sync, setSync] = useState<{ state: SyncState; message?: string }>({ state: gardenOffered ? 'reading' : 'browser-only' })
  const offered = useRef(gardenOffered)
  const pushTimer = useRef<Record<string, ReturnType<typeof setTimeout>>>({})
  const failed = (e: unknown) => {
    const serverHasNoSpaceCalls = e instanceof SpaceError && (e.status === 404 || e.status === 501 || e.code === 'MethodNotImplemented')
    if (serverHasNoSpaceCalls) { offered.current = false; markServerWithoutSpaces(); setSync({ state: 'browser-only' }) }
    else if (e instanceof SpaceError && (e.code === 'ScopeMissingError' || e.status === 401 || e.status === 403)) setSync({ state: 'needs-grant' })
    else if (e instanceof TypeError) setSync({ state: 'offline' })
    else setSync({ state: 'error', message: e instanceof Error ? e.message : String(e) })
  }

  const [clash, setClash] = useState<string | null>(null)
  const [held, setHeld] = useState<string[]>([])
  const [outside, setOutside] = useState<Record<string, number>>({})
  const bump = useCallback((keys: string[]) => {
    if (keys.length) setOutside((o) => { const n = { ...o }; for (const k of keys) n[k] = (n[k] ?? 0) + 1; return n })
  }, [])

  const keepBoth = useCallback((mine: Note, theirs: Note): Note => {
    const taken = new Set(notesRef.current.map((x) => x.title))
    const base = mine.title || 'Untitled'
    let title = `${base} (this browser's version)`
    for (let i = 2; taken.has(title); i++) title = `${base} (this browser's version ${i})`
    const copy: Note = { ...newNote(did, title), content: mine.content, tags: mine.tags, inGarden: true }
    setNotes((prev) => [...(prev ?? []).map((x) => (x.key === theirs.key ? { ...x, ...theirs } : x)), copy])
    putNotes([theirs, copy])
    setClash(`"${theirs.title || 'Untitled'}" changed elsewhere; this browser's copy is "${copy.title}"`)
    bump([theirs.key])
    return copy
  }, [did, bump])

  const pushNote = useCallback(async (n: Note) => {
    setSync({ state: 'saving' })
    let wrote: Awaited<ReturnType<typeof saveToGarden>>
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
      const coverImage = wrote.coverImage && latest.cover === n.cover ? { coverImage: wrote.coverImage } : {}
      const next = { ...latest, garden: wrote.garden, syncedAt: same ? n.updatedAt : latest.syncedAt, ...(wrote.cid ? { cid: wrote.cid } : {}), ...coverImage }
      setNotes((prev) => (prev ?? []).map((x) => (x.key === n.key ? next : x)))
      putNote(next)
    }
    setSync({ state: 'saved' })
  }, [session, keepBoth])

  const pushSoon = useCallback((n: Note) => {
    const keptInBrowserFromBeforeTheGarden = !n.inGarden && !n.syncedAt
    if (!offered.current || keptInBrowserFromBeforeTheGarden) return
    clearTimeout(pushTimer.current[n.key])
    pushTimer.current[n.key] = setTimeout(() => {
      const latest = notesRef.current.find((x) => x.key === n.key)
      if (latest) pushNote(latest).catch(failed)
    }, 1200)
  }, [pushNote])

  const syncAll = useCallback(async () => {
    if (!offered.current) return
    setSync({ state: 'reading' })
    try {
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
      for (const n of m.notes) {
        const ref = n.coverImage
        if (!ref || n.cover) continue
        readCover(session, n.garden ?? 'main', ref).then((cover) => {
          const latest = notesRef.current.find((x) => x.key === n.key)
          if (!latest || latest.cover || latest.coverImage?.ref.$link !== ref.ref.$link) return
          const next = { ...latest, cover }
          setNotes((prev) => (prev ?? []).map((x) => (x.key === next.key ? next : x)))
          putNote(next)
        }).catch(() => {})
      }
      for (const { mine, theirs } of m.clashes) await pushNote(keepBoth(mine, theirs))
      for (const n of m.push) await pushNote(n)
      const pushedNow = new Set(m.push.map((n) => n.key))
      const coversWaitingToGoUp = m.notes.filter((n) => n.cover && !n.coverImage && n.inGarden && !pushedNow.has(n.key))
      if (coversWaitingToGoUp.length && await mayUploadImages(session)) for (const n of coversWaitingToGoUp) await pushNote(n)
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
      let pending: string | null = null
      try { pending = sessionStorage.getItem(PENDING); sessionStorage.removeItem(PENDING) } catch {}
      const n = pending ? ns.find((x) => x.rkey === pending) : undefined
      if (n) { setView({ kind: 'note', rkey: n.rkey }); window.location.hash = `#/note/${n.rkey}`; startPublish(n) }
    }).catch((e: unknown) => setStoreError(e instanceof Error ? e.message : String(e)))
    const onHash = (e?: Event) => {
      if (e && window.location.hash !== wentTo.current) focusAfter.current = true
      wentTo.current = null
      setView(readHash())
    }
    onHash()
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [did])

  const focusAfter = useRef(false)
  const wentTo = useRef<string | null>(null)
  const go = (v: View) => {
    const leaving = view.kind === 'note' ? notesRef.current.find((n) => n.rkey === view.rkey) : undefined
    const leftUntitledAndEmpty = !!leaving && !leaving.title.trim() && isEmpty(leaving) && !leaving.publishedAt && !(v.kind === 'note' && v.rkey === leaving.rkey)
    if (leaving && leftUntitledAndEmpty) {
      setNotes((prev) => (prev ?? []).filter((x) => x.key !== leaving.key))
      deleteNote(leaving.key)
      if (leaving.garden) removeFromGarden(session, leaving.rkey, leaving.garden).catch(failed)
    }
    focusAfter.current = true
    wentTo.current = hashOf(v)
    window.location.hash = hashOf(v)
    setView(v)
  }

  useEffect(() => {
    if (!focusAfter.current) return
    focusAfter.current = false
    const el = document.getElementById(view.kind === 'note' || view.kind === 'title' ? 'title' : 'view-heading')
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
  const byTitle = useMemo(() => {
    const m = new Map<string, Note[]>()
    for (const n of [...(notes ?? [])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
      if (n.compostedAt || !n.title) continue
      m.set(n.title, [...(m.get(n.title) ?? []), n])
    }
    return m
  }, [notes])
  const byTitleRef = useRef(byTitle)
  byTitleRef.current = byTitle
  const conceptBack = useMemo(() => {
    const m = new Map<string, Note[]>()
    for (const n of notes ?? []) if (!n.compostedAt) for (const t of conceptNames(n)) m.set(t, [...(m.get(t) ?? []), n])
    return m
  }, [notes])
  const current = view.kind === 'note' ? (notes ?? []).find((n) => n.rkey === view.rkey)
    : view.kind === 'title' ? byTitle.get(view.name)?.[0] : undefined
  const missing = !!notes && view.kind === 'title' && !current
  useEffect(() => { setPanelOpen(false) }, [current?.key])

  function create(title = ''): Note {
    const gardenIsOn = offered.current && sync.state !== 'browser-only'
    const n = { ...newNote(did, title), ...(gardenIsOn ? { inGarden: true } : {}) }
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

  function setCover(key: string, cover: Blob) {
    const n = notesRef.current.find((x) => x.key === key)
    if (!n) return
    const { coverImage: _old, ...rest } = n
    save({ ...rest, cover })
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

  async function startPublish(n: Note) {
    if (!(await canPublish(session))) { setPub({ step: 'ask-scope', note: n }); return }
    let pubs: Publication[] = []
    try { pubs = await listPublications(session) } catch {}
    const was = n.publishedSite && publicationUri(n.publishedSite)
    const choice = (was && pubs.some((p) => p.uri === was) ? was : pubs[0]?.uri) ?? 'new'
    setPub({ step: 'confirm', note: n, pubs, choice, draftOfNewPublication: { name: '', url: '', description: '' }, keepLinks: false })
  }

  function askScope(n: Note) {
    try { sessionStorage.setItem(PENDING, n.rkey) } catch {}
    requestPublishScope()
  }

  async function doPublish(n: Note, choice: PublicationChoice, draft: NewPublication, keepLinks: boolean, chosenName = '') {
    setPub({ step: 'working', note: n })
    try {
      const publication = choice === 'new' ? await createPublication(session, draft) : null
      const site = publication ? publication.uri : choice
      const name = publication ? publication.name : chosenName
      const latest = notesRef.current.find((x) => x.key === n.key) ?? n
      const unlink = new Set(keepLinks ? [] : outgoing(latest).filter((u) => { const t = byUri.get(u); return !t || !t.publishedAt }))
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
    if (!confirm(`Unpublish "${n.title || 'Untitled'}"?`)) return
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

  const conceptHref = (name: string) => { const n = byTitleRef.current.get(name)?.[0]; return n ? `#/note/${n.rkey}` : hashOf({ kind: 'title', name }) }
  function openConcept(name: string) {
    const n = byTitleRef.current.get(name)?.[0]
    go(n ? { kind: 'note', rkey: n.rkey } : { kind: 'title', name })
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
  useEffect(() => {
    if ((section !== 'repositories' && view.kind !== 'garden-settings' && view.kind !== 'website') || repos) return
    setRepos({ state: 'loading' })
    listRepositories((path) => session.fetchHandler(path, { method: 'GET' }), did)
      .then((value) => setRepos({ state: 'ready', value }), (e) => setRepos({ state: 'failed', message: e instanceof Error ? e.message : String(e) }))
  }, [section, view.kind, repos, session, did])
  const agentDids = async (ids: string[]) => (await Promise.all(ids.map(async (id) => {
    if (id.startsWith('did:')) return id
    const answer = await publicFetch(`${HANDLE_RESOLVER}/xrpc/com.atproto.identity.resolveHandle?${new URLSearchParams({ handle: id })}`).catch(() => null)
    const body = answer?.ok ? ((await answer.json()) as { did?: unknown }) : null
    return typeof body?.did === 'string' ? body.did : null
  }))).filter((d): d is string => d !== null)
  const siteRepo = repos?.state === 'ready' && site.repository
    ? repos.value.find((r) => r.confirmed && r.owner === site.repository?.owner && r.name === site.repository?.name) ?? null : null
  const proposalSource = useMemo<ProposalSource | null>(() => {
    if (!siteRepo?.knot) return null
    const knot = siteRepo.knot
    const knotFor = async (p: Proposal) => (p.sourceRepo === siteRepo.repoDid ? knot : (await knotOf(p.sourceRepo, PLC_DIRECTORY, publicFetch)) ?? knot)
    return {
      list: async () => listProposals(knot, siteRepo.repoDid, await agentDids(site.agents), PLC_DIRECTORY, publicFetch),
      pages: async (p) => listPages(await knotFor(p), p.sourceRepo, p.head, publicFetch),
      files: async (p) => knotFiles(await knotFor(p), p.sourceRepo, p.head, publicFetch),
      targetHead: (p) => branchHead(knot, siteRepo.repoDid, p.targetBranch, publicFetch),
      approve: approveProposal ?? (canManageRepos ? (p, targetHead) => mergeChange(session, {
        targetRepo: siteRepo.repoDid, targetBranch: p.targetBranch, targetCommit: targetHead,
        sourceRepo: p.sourceRepo, sourceCommit: p.head, message: p.title || 'Approved in Garden',
      }) : undefined),
      elsewhere: (p) => `https://tangled.org/${siteRepo.owner}/${siteRepo.name}/pulls/${p.ticket.split('/').pop()}`,
      name: (did) => verifiedHandle(did, PLC_DIRECTORY, HANDLE_RESOLVER, publicFetch),
    }
  }, [siteRepo?.knot, siteRepo?.repoDid, siteRepo?.owner, siteRepo?.name, approveProposal, canManageRepos, session, site.agents])
  const repositoryWriter: RepositoryWriter = {
    allowed: canManageRepos,
    ask: () => { try { sessionStorage.setItem(PENDING_VIEW, '#/settings') } catch {} requestRepositoryScope?.() },
    create: async (name, description) => {
      const made = await createRepository(session, { name, description, source: siteStarter })
      setSite((s) => ({ ...s, repository: { owner: did, name: made.name } }))
      setRepos(null)
    },
  }
  const publicationWriter: PublicationWriter = {
    allowed: canWrite,
    ask: () => { try { sessionStorage.setItem(PENDING_VIEW, '#/settings') } catch {} requestPublishScope() },
    create: async (p) => { const made = await createPublication(session, p); await loadPubs(); return made.uri },
  }
  const settingsSaver: SettingsSaver = {
    save: async (s) => {
      try { await saveGardenSettings(session, s, theGarden.title) } catch (e) {
        if (e instanceof SpaceError && (e.code === 'ScopeMissingError' || e.status === 401 || e.status === 403)) throw grantNeeded()
        throw e
      }
    },
    askGrant: () => {
      try { sessionStorage.setItem(PENDING_VIEW, '#/settings'); sessionStorage.setItem(PENDING_SETTINGS, JSON.stringify({ domain: site.domain, publication: site.publication, repository: site.repository })) } catch {}
      requestGardenScope()
    },
  }
  const memberWriter: MemberWriter = {
    add: async (id) => {
      const [did] = await agentDids([id])
      if (!did) throw new Error(`No account for ${id}`)
      await chatTransport!.ensureSpace()
      await chatTransport!.putMembers([did])
      return did
    },
    remove: async (did) => { await chatTransport!.removeMembers([did]) },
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

  const pageTitle =
    view.kind === 'note' ? (current?.title || 'Untitled')
      : view.kind === 'title' ? (current ? current.title || 'Untitled' : '')
      : view.kind === 'compost' ? 'Compost'
      : view.kind === 'publications' ? 'Publications'
      : view.kind === 'publication' ? (pubs?.find((p) => rkeyOf(p.uri) === view.rkey)?.name || 'Publication')
      : view.kind === 'automations' ? 'Automations'
      : view.kind === 'repositories' ? 'Repositories'
      : view.kind === 'repository' ? view.route.name
      : view.kind === 'today' ? 'Today'
      : 'Personal'
  const bandMode: GardenMode | null = view.kind === 'website' ? 'website' : view.kind === 'home' ? 'content' : null
  const agentActs = useAgentActs(site.agents, proposalSource, chatTransport, view.kind === 'home' || view.kind === 'website' || view.kind === 'garden-settings', view.kind)
  const theGarden = { id: 'garden', title: 'Personal' }
  const navigation: NavItem[] = [
    {
      name: 'Gardens', icon: HomeIcon, onClick: () => go({ kind: 'home' }),
      current: section === 'garden' && view.kind !== 'home' && view.kind !== 'compost' && view.kind !== 'website' && view.kind !== 'garden-settings' && !current,
      subItems: [
        { name: theGarden.title, current: view.kind === 'home' || view.kind === 'website' || view.kind === 'garden-settings' || section !== 'garden' || (!!current && !current.compostedAt), onClick: () => go({ kind: 'home' }) },
        { name: 'Compost', current: view.kind === 'compost' || !!current?.compostedAt, onClick: () => go({ kind: 'compost' }) },
      ],
    },
  ]
  const sideNote = 'side-note text-xs text-gray-200 mt-3'
  const below = (
    <>
      {section === 'garden' ? (
        <nav className="side-garden" aria-label="Notes">
          <ul className="side-list space-y-1">
            <li><button type="button" className={`side-link group flex items-center justify-between gap-2 w-full text-left px-2 py-1 text-sm font-medium rounded-md ${view.kind === 'today' ? 'active bg-gray-400 text-gray-200' : 'text-gray-200 hover:bg-gray-50 hover:text-gray-900'}`} onClick={() => go({ kind: 'today' })}>Today</button></li>
          </ul>
          {storeError ? null : <SyncLine sync={sync} grant={requestGardenScope} />}
          {held.length && sync.state !== 'browser-only' && sync.state !== 'needs-grant' ? (
            <div className={`${sideNote} held-line`}>
              <p className="text-xs">{held.length === 1 ? '1 note' : `${held.length} notes`} only in this browser</p>
              <button type="button" className={`${btn('transparent', { size: 'sm' })} mt-1`} onClick={moveHeld}>Move {held.length === 1 ? 'it' : 'them'} to your garden</button>
            </div>
          ) : null}
          {clash ? <div className={`${sideNote} clash-line`} role="alert"><p className="text-xs">{clash}</p> <button type="button" className={`${btn('transparent', { size: 'sm' })} mt-1`} onClick={() => setClash(null)}>OK</button></div> : null}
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
        </nav>
      ) : null}
      {section === 'repositories' ? (
        <nav className="side-garden" aria-label="Repositories">
          <ul className="side-list space-y-1">
            <li><button type="button" className={`side-link group flex items-center justify-between gap-2 w-full text-left px-2 py-1 text-sm font-medium rounded-md ${view.kind === 'repositories' ? 'active bg-gray-400 text-gray-200' : 'text-gray-200 hover:bg-gray-50 hover:text-gray-900'}`} onClick={() => go({ kind: 'repositories' })}>All repositories</button></li>
            {(repos?.state === 'ready' ? repos.value.filter((r) => r.confirmed) : []).map((r) => (
              <li key={r.name}><button type="button" className={`side-link group flex items-center justify-between gap-2 w-full text-left px-2 py-1 text-sm font-medium rounded-md ${view.kind === 'repository' && view.route.owner === did && view.route.name === r.name ? 'active bg-gray-400 text-gray-200' : 'text-gray-200 hover:bg-gray-50 hover:text-gray-900'}`}
                onClick={() => go({ kind: 'repository', route: { owner: did, name: r.name, tab: 'files', ref: null, path: '' } })}>{r.name}</button></li>
            ))}
          </ul>
        </nav>
      ) : null}
    </>
  )

  const headerActions = (exact: boolean) => (
    <>
      <Search exact={exact} search={query} setSearch={setQuery} title={theGarden.title} results={q ? listed.map((n) => ({ key: n.key, title: n.title || 'Untitled', href: `#/note/${n.rkey}` })) : []}
        onSelect={(r) => { const n = listed.find((x) => x.key === r.key); if (n) { setQuery(''); go({ kind: 'note', rkey: n.rkey }) } }} />
      <NewButton exact={exact} onClick={() => go({ kind: 'note', rkey: create().rkey })} />
    </>
  )

  const aNoteIsStillLoading = notes === null && !storeError && (view.kind === 'note' || view.kind === 'title')
  if (aNoteIsStillLoading) {
    return (
      <div className="page" id="page">
        <Loader className="flex flex-row justify-center mt-36" label="Loading" />
      </div>
    )
  }

  return (
    <LeftNavLayout navigation={navigation} below={below} pageTitle={pageTitle} name={`@${handle ?? did}`} avatar={avatar} logout={onSignOut}
      onHome={() => go({ kind: 'home' })} wide={view.kind === 'home' || view.kind === 'compost' || view.kind === 'website' || view.kind === 'garden-settings'} bare={!!current || missing}
      actions={headerActions(false)}
      header={view.kind === 'home' || view.kind === 'compost' || view.kind === 'website' || view.kind === 'garden-settings' ? (openSidebar) => <GardenHeader title={pageTitle} openSidebar={openSidebar} actions={headerActions(true)} />
        : missing ? (openSidebar) => <NoteHeader title="" author={`@${handle ?? did}`} avatar={avatar} onTrash={() => {}} openSidebar={openSidebar} />
        : current ? (openSidebar) => (
          <NoteHeader title={current.title || 'Untitled'} author={`@${handle ?? did}`} avatar={avatar} createdAt={current.createdAt} updatedAt={current.updatedAt}
            onTrash={current.compostedAt ? undefined : () => toCompost(current)}
            gardens={[theGarden]} currentGarden={theGarden} onMove={() => {}}
            publishHeading={current.publishedAt ? 'Published' : 'Publish to'}
            publishItems={current.compostedAt ? [] : current.publishedAt
              ? [{ label: 'Publish again…', onClick: () => startPublish(current) }, { label: 'Unpublish', onClick: () => doUnpublish(current) }]
              : [{ label: 'A publication…', onClick: () => startPublish(current) }]}
            openSidebar={openSidebar} />
        ) : undefined}>
          {notes === null && !storeError ? <p>Opening your garden…</p> : null}
          {storeError ? (
            <p className="note-banner">This browser won&apos;t keep notes.</p>
          ) : null}
          {view.kind === 'home' || view.kind === 'website' || view.kind === 'garden-settings' ? (
            <GardenBand title={theGarden.title} site={site} pubs={pubs} mode={bandMode} acts={agentActs}
              onMode={(m) => go({ kind: m === 'website' ? 'website' : 'home' })} settingsHref="#/settings" settingsCurrent={view.kind === 'garden-settings'} />
          ) : null}
          {view.kind === 'website' ? <WebsiteBuilder site={site} pubs={pubs} chat={chatTransport ? { transport: chatTransport, askGrant: requestGardenScope } : null} proposals={proposalSource} /> : null}
          {view.kind === 'garden-settings' ? (
            <GardenSettings title={theGarden.title} site={site} pubs={pubs} repos={repos?.state === 'ready' ? repos.value : repos?.state === 'failed' ? [] : null} onChange={setSite}
              writer={requestRepositoryScope ? repositoryWriter : undefined} members={chatTransport ? memberWriter : undefined} publisher={publicationWriter} saver={gardenOffered ? settingsSaver : undefined} />
          ) : null}
          {notes && view.kind === 'home' ? (
            <section className="garden-home">
              <h1 id="view-heading" tabIndex={-1} className="sr-only">Personal</h1>
              <Cards notes={live} handle={`@${handle ?? did}`} avatar={avatar} hrefOf={(n) => `#/note/${n.rkey}`} open={(n) => go({ kind: 'note', rkey: n.rkey })} />
            </section>
          ) : null}
          {notes && view.kind === 'today' ? (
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
          {view.kind === 'repositories' ? <RepositoriesView owner={did} repos={repos ?? { state: 'loading' }} /> : null}
          {view.kind === 'repository' ? (
            <RepositoryView key={`${view.route.owner}/${view.route.name}`} route={view.route}
              ownPds={view.route.owner === did ? (path) => session.fetchHandler(path, { method: 'GET' }) : null} />
          ) : null}
          {notes && view.kind === 'compost' ? (
            <section className="garden-home">
              <h1 id="view-heading" tabIndex={-1} className="sr-only">Compost</h1>
              <Cards notes={compost} handle={`@${handle ?? did}`} avatar={avatar} hrefOf={(n) => `#/note/${n.rkey}`} open={(n) => go({ kind: 'note', rkey: n.rkey })} />
            </section>
          ) : null}
          {notes && view.kind === 'note' && !current ? <p>That note isn&apos;t in this browser.</p> : null}
          {missing ? (
            <WithConnections panelOpen={panelOpen} setPanelOpen={setPanelOpen}
              coverButton={<CoverImageButton onSave={() => {}} />}
              panel={<ConnectionsPanel className="w-full md:w-auto shrink-0" title="" linksFrom={[]} linksTo={[]} tags={[]}
                open={(n) => go({ kind: 'note', rkey: n.rkey })} openTag={() => {}} onClose={() => setPanelOpen(false)} />}>
              {null}
            </WithConnections>
          ) : null}
          {current ? (
            <WithConnections panelOpen={panelOpen} setPanelOpen={setPanelOpen}
              coverButton={<CoverImageButton onSave={(image) => setCover(current.key, image)} />}
              cover={current.cover ? <Cover image={current.cover} alt={current.title} /> : null}
              panel={
              <ConnectionsPanel className="w-full md:w-auto shrink-0" title={current.title || 'Untitled'}
                linksFrom={unique([...outgoing(current).map((u) => byUri.get(u)), ...conceptNames(current).map((t) => byTitle.get(t)?.[0])]).filter((n) => n.key !== current.key)}
                namesFrom={conceptNames(current).filter((t) => !byTitle.has(t))}
                openName={openConcept}
                linksTo={unique([...(back.get(uriOf(current)) ?? []), ...(current.title ? conceptBack.get(current.title) ?? [] : [])]).filter((n) => n.key !== current.key)}
                tags={current.tags}
                open={(n) => go({ kind: 'note', rkey: n.rkey })}
                openTag={(tag) => { setQuery(`#${tag}`); setTimeout(() => document.getElementById('search')?.focus(), 0) }}
                onClose={() => setPanelOpen(false)} />
            }>
            <article className="note" key={`${current.key}:${outside[current.key] ?? 0}`}>
              {current.compostedAt ? (
                <p className="note-banner">This note is in the compost. <button type="button" className={inlineLink} onClick={() => restore(current)}>Restore it</button>{' '}
                  <button type="button" className={inlineLink} onClick={() => { if (confirm(`Delete "${current.title || 'Untitled'}" for good?`)) { destroy(current); go({ kind: 'compost' }) } }}>Delete for good</button></p>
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
                  const body = document.querySelector<HTMLElement>('.note-editor .ProseMirror, .ProseMirror')
                  if (body) body.focus(); else (e.target as HTMLInputElement).blur()
                }} />
              {current.publishedAt ? (
                <p className="note-dates"><strong className="pub-state">{current.publishedUpdatedAt === current.updatedAt ? 'Published' : 'Published, edited since'}</strong></p>
              ) : null}
              <Tags note={current} onChange={(tags) => save({ ...current, tags })} />
              <NoteEditor
                noteKey={current.key}
                content={current.content}
                linkItems={linkItems}
                resolveLink={resolveLink}
                onChange={(c) => onContent(current.key, c)}
                onOpenLink={openUri}
                conceptHref={conceptHref}
                onOpenConcept={openConcept}
              />
            </article>
            </WithConnections>
          ) : null}
      {pub ? (
        <PublishDialog
          pub={pub}
          handle={handle ?? did}
          unpublishedLinks={outgoing(pub.note).map((u) => byUri.get(u)).filter((n): n is Note => !!n && !n.publishedAt && n.key !== pub.note.key)}
          onClose={() => setPub(null)}
          onAskScope={() => askScope(pub.note)}
          onChoice={(choice) => pub.step === 'confirm' && setPub({ ...pub, choice })}
          onDraft={(draft) => pub.step === 'confirm' && setPub({ ...pub, choice: 'new', draftOfNewPublication: draft })}
          onPublish={() => pub.step === 'confirm' && doPublish(pub.note, pub.choice, pub.draftOfNewPublication, pub.keepLinks, pub.pubs.find((p) => p.uri === pub.choice)?.name)}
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
  const problem = pub.step === 'confirm' && pub.choice === 'new' ? checkPublication(pub.draftOfNewPublication) : null
  const removing = pub.step === 'unpublished' || (pub.step === 'working' && pub.action === 'unpublish')
  const publishOff = pub.step === 'confirm' && (!!problem || (pub.choice !== 'new' && !publicationUri(pub.choice)))
  const title = pub.note.title || 'Untitled'
  const cancel = <button type="button" className={btn()} data-autofocus onClick={onClose}>Cancel</button>
  const one = (label: string, run = onClose) => <button type="button" className={btn('primary')} data-autofocus onClick={run}>{label}</button>
  const footer = pub.step === 'ask-scope' ? <>{cancel}{one('Continue to your server', onAskScope)}</>
    : pub.step === 'confirm' ? <>{cancel}
        <button type="button" className={btn('primary', { disabled: publishOff })} disabled={publishOff} onClick={onPublish}>
          Publish<TickCircle className="ml-1 h-4 w-4" />
        </button></>
    : pub.step === 'done' || pub.step === 'unpublished' ? one('Done')
    : pub.step === 'error' ? one('Close')
    : null
  return (
    <Modal open onClose={onClose} titleId="pub-title" footer={footer}
      title={<>{removing ? 'Unpublish' : 'Publish'} &ldquo;{title}&rdquo;</>}>
      {pub.step === 'confirm' ? (
        <>
          <fieldset className="space-y-2 text-sm">
            <legend className="text-sm font-medium text-gray-900 mb-2">Publication</legend>
            {pub.pubs.map((p) => (
              <label key={p.uri} className="flex items-baseline gap-2"><input type="radio" name="publication" className="text-my-green focus:ring-my-green" checked={pub.choice === p.uri} onChange={() => onChoice(p.uri)} /> <span>{p.name || p.url} <span className="text-gray-500">{p.url}</span></span></label>
            ))}
            <label className="flex items-baseline gap-2"><input type="radio" name="publication" className="text-my-green focus:ring-my-green" checked={pub.choice === 'new'} onChange={() => onChoice('new')} /> {pub.pubs.length ? 'A new publication' : 'Name your publication'}</label>
            {pub.choice === 'new' ? (
              <div className="pl-6">
                <PublicationFields draft={pub.draftOfNewPublication} onDraft={onDraft} urlPlaceholder={`https://${handle}`} />
              </div>
            ) : null}
          </fieldset>
          {unpublishedLinks.length ? (
            <fieldset className="space-y-2 text-sm bg-gray-100 rounded-lg px-4 py-3">
              <legend className="float-left w-full font-medium text-gray-900 mb-2">Links to unpublished notes: {unpublishedLinks.map((n) => n.title || 'Untitled').join(', ')}</legend>
              <label className="flex items-baseline gap-2 clear-left"><input type="radio" name="links" className="text-my-green focus:ring-my-green" checked={!pub.keepLinks} onChange={() => onKeepLinks(false)} /> As plain text</label>
              <label className="flex items-baseline gap-2"><input type="radio" name="links" className="text-my-green focus:ring-my-green" checked={pub.keepLinks} onChange={() => onKeepLinks(true)} /> As links</label>
            </fieldset>
          ) : null}
          {problem ? <p className="ipt-error-message" role="status">{problem}</p> : null}
        </>
      ) : null}
      {pub.step === 'working' ? <p>Writing to your account…</p> : null}
      {pub.step === 'done' ? (
        <p>Published{pub.publication ? <> in <strong>{pub.publication}</strong></> : null}.</p>
      ) : null}
      {pub.step === 'unpublished' ? <p>Unpublished.</p> : null}
      {pub.step === 'error' ? <p>That didn&apos;t work: {pub.message}</p> : null}
    </Modal>
  )
}

function Cover({ image, alt }: { image: Blob; alt: string }) {
  const src = useObjectUrl(image)
  return src ? <img className="w-full" src={src} alt={alt} /> : null
}

function Tags({ note, onChange }: { note: Note; onChange: (tags: string[]) => void }) {
  return (
    <div className="note-tags">
      <label htmlFor="tags" className="text-sm font-medium text-gray-900">Tags</label>
      <input id="tags" className="ipt tags-input" placeholder="garden, reading" defaultValue={note.tags.join(', ')}
        onBlur={(e) => {
          const tags = [...new Set(e.target.value.split(/[,\s]+/).map((t) => t.replace(/^#/, '').trim()).filter(Boolean))]
          if (tags.join(',') !== note.tags.join(',')) onChange(tags)
        }} />
    </div>
  )
}

function Home({ notes, open, create }: { notes: Note[]; open: (n: Note) => void; create: () => void }) {
  if (!notes.length) {
    return (
      <section className="home">
        <h1 id="view-heading" tabIndex={-1}>Today</h1>
        <p><button type="button" className={btn('primary')} onClick={create}>Plant the first note</button></p>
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
        <ul>{toWrite.map((n) => <li key={n.key}><button type="button" className={textLink} onClick={() => open(n)}>{n.title || 'Untitled'}</button></li>)}</ul>
      ) : <p className="muted">None.</p>}
      <h2>Touched today</h2>
      {touched.length ? (
        <ul>{touched.map((n) => <li key={n.key}><button type="button" className={textLink} onClick={() => open(n)}>{n.title || 'Untitled'}</button></li>)}</ul>
      ) : <p className="muted">Nothing yet. <button type="button" className={inlineLink} onClick={create}>Start a note</button></p>}
      <p className="home-end">That&apos;s all for today.</p>
      {notes.length ? (
        <details className="home-all">
          <summary>Every note, by title ({notes.length})</summary>
          <ul>{[...notes].sort((a, b) => (a.title || '\uffff').localeCompare(b.title || '\uffff')).map((n) => (
            <li key={n.key}><button type="button" className={textLink} onClick={() => open(n)}>{n.title || 'Untitled'}</button>
              {n.tags.length ? <span className="muted"> {n.tags.map((t) => '#' + t).join(' ')}</span> : null}</li>
          ))}</ul>
        </details>
      ) : null}
    </section>
  )
}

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
    offline: 'Offline.',
    'needs-grant': 'Private garden not allowed yet.',
    error: `Couldn't reach your garden${sync.message ? `: ${sync.message}` : ''}`,
    'browser-only': 'Kept in this browser only.',
  }
  return (
    <p className="side-note sync-line text-xs text-gray-200 mt-2" role="status">
      {text[sync.state]}
      {sync.state === 'needs-grant' ? <> <button type="button" className={`${btn('transparent', { size: 'sm' })} mt-1`} onClick={grant}>Continue to your server</button></> : null}
    </p>
  )
}
