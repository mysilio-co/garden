'use client'

import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { CogIcon, ExternalLinkIcon } from '@heroicons/react/outline'
import { NOT_ALLOWED } from '@/lib/scopes'
import { btn } from './legacy/buttons'
import { checkPublication, type NewPublication, type Publication } from '@/lib/publish'
import type { Repository } from '@/lib/tangled'
import { repositoryHash } from '@/lib/tangled-routes'
import { buildPreview, PREVIEW_SANDBOX, type Preview, type SiteFiles } from '@/lib/preview'
import { latestActs, unchangedSinceShown, type Proposal } from '@/lib/proposals'
import { repositoryNameProblem } from '@/lib/tangled-write'
import { ChatError, chatRecord, readChat, type ChatMessage, type ChatTransport } from '@/lib/chat'

export type GardenSite = {
  domain: string
  publication: string | null
  repository: { owner: string; name: string } | null
  agents: string[]
}

export const noSite: GardenSite = { domain: '', publication: null, repository: null, agents: [] }

export type ChatPane = { transport: ChatTransport }

export type GardenMode = 'content' | 'website'

const hostOf = (url: string | undefined) => { if (!url) return ''; try { return new URL(url).host } catch { return url } }

const initialsOf = (id: string) => (id.replace(/^did:[a-z]+:/, '').replace(/^@/, '').replace(/[^a-z0-9]/gi, '').slice(0, 2) || '?').toUpperCase()

export function siteOf(site: GardenSite, pubs: Publication[] | null): Publication | undefined {
  return site.publication ? pubs?.find((p) => p.uri === site.publication) : undefined
}

export const domainOf = (input: string) => input.trim().replace(/^[a-z]+:\/\//i, '').replace(/\/.*$/, '').toLowerCase()

export function siteUrl(site: GardenSite, pubs: Publication[] | null): string | null {
  const domain = domainOf(site.domain)
  if (domain) return `https://${domain}/`
  return siteOf(site, pubs)?.url ?? null
}

/** Each agent's latest act while the band is shown: proposals are read again when `moment` changes, chat messages also every CHAT_REFRESH_MS. */
export function useAgentActs(agents: string[], proposals: ProposalSource | null, chat: ChatTransport | null, shown: boolean, moment: string): Record<string, string> {
  const dids = agents.filter((a) => a.startsWith('did:'))
  const didKey = dids.join(' ')
  const [proposed, setProposed] = useState<Proposal[]>([])
  const [messages, setMessages] = useState<ChatMessage[]>([])
  useEffect(() => {
    if (!shown || !proposals || !didKey) return
    let current = true
    proposals.list().then((found) => { if (current) setProposed(found) }, () => {})
    return () => { current = false }
  }, [proposals, shown, moment, didKey])
  useEffect(() => {
    if (!shown || !chat || !didKey) return
    let stop = false
    const load = () => readChat(chat, didKey.split(' ')).then((m) => { if (!stop) setMessages(m) }, () => {})
    load()
    const timer = setInterval(load, CHAT_REFRESH_MS)
    return () => { stop = true; clearInterval(timer) }
  }, [chat, shown, moment, didKey])
  return useMemo(() => latestActs(didKey ? didKey.split(' ') : [], proposals ? proposed : [], chat ? messages : []), [didKey, proposals, proposed, chat, messages])
}

export function GardenBand({ title, site, pubs, mode, onMode, settingsHref, settingsCurrent, acts = {} }: {
  title: string; site: GardenSite; pubs: Publication[] | null; mode: GardenMode | null
  onMode: (mode: GardenMode) => void; settingsHref: string; settingsCurrent: boolean; acts?: Record<string, string>
}) {
  const pub = siteOf(site, pubs)
  const url = siteUrl(site, pubs)
  const domain = hostOf(url ?? undefined)
  const [iconFailed, setIconFailed] = useState(false)
  useEffect(() => setIconFailed(false), [domain])
  return (
    <header className="garden-band" aria-label={`${title} site`}>
      <div className="garden-band-site">
        <div className="garden-band-icon" aria-hidden="true">
          {domain && !iconFailed
            ? <img src={`https://${domain}/favicon.ico`} alt="" width={40} height={40} onError={() => setIconFailed(true)} referrerPolicy="no-referrer" />
            : <span>{domain ? domain[0].toUpperCase() : title[0]}</span>}
        </div>
        <div className="garden-band-text">
          {url ? (
            <a className="garden-band-domain" href={url} target="_blank" rel="noopener noreferrer">{domain}<ExternalLinkIcon className="h-4 w-4" aria-hidden="true" /></a>
          ) : <span className="garden-band-domain muted">No website</span>}
          {pub ? <span className="garden-band-name"><a className="garden-band-pub" href={`#/publications/${pub.uri.split('/').pop()}`}>{pub.name}</a>{pub.description ? <span className="muted"> · {pub.description}</span> : null}</span> : null}
          <span className="garden-band-facts">
            {site.repository ? <a className="garden-band-chip" title="Repository" href={repositoryHash({ owner: site.repository.owner, name: site.repository.name, tab: 'files', ref: null, path: '' })}>{site.repository.name}</a> : null}
            {site.agents.length ? (
              <span className="garden-band-agents" aria-label={`${site.agents.length} ${site.agents.length === 1 ? 'agent' : 'agents'}`}>
                {site.agents.slice(0, 5).map((a) => (
                  <Fragment key={a}>
                    <span className="garden-band-agent" title={a}>{initialsOf(a)}</span>
                    {acts[a] ? <span className="garden-band-act" title={acts[a]}>{acts[a]}</span> : null}
                  </Fragment>
                ))}
              </span>
            ) : null}
          </span>
        </div>
      </div>
      <div className="garden-band-controls">
        <div className="garden-band-toggle" role="group" aria-label="View">
          <button type="button" aria-pressed={mode === 'content'} onClick={() => onMode('content')}>Content</button>
          <button type="button" aria-pressed={mode === 'website'} onClick={() => onMode('website')}>Website</button>
        </div>
        <a className="garden-band-settings" href={settingsHref} aria-current={settingsCurrent ? 'page' : undefined}>
          <CogIcon className="h-5 w-5" aria-hidden="true" /><span>Settings</span>
        </a>
      </div>
    </header>
  )
}

export type ProposalSource = {
  /** Readies the site's repository for proposals. Only Website calls it, because it can write to the repository. */
  start: () => Promise<void>
  list: () => Promise<Proposal[]>
  pages: (p: Proposal) => Promise<string[]>
  files: (p: Proposal) => Promise<SiteFiles>
  targetHead: (p: Proposal) => Promise<string>
  approve?: (p: Proposal, targetHead: string) => Promise<void>
  elsewhere?: (p: Proposal) => string
  name?: (did: string) => Promise<string | null>
}

type Shown = { proposal: Proposal; page: string; pages: string[]; preview: Preview; targetHead: string }
type Step = { kind: 'reading' } | { kind: 'none' } | { kind: 'failed'; message: string }
  | { kind: 'proposed'; shown: Shown | null; building: boolean; problem?: string; approveFailed?: boolean }
  | { kind: 'approving'; shown: Shown } | { kind: 'approved'; shown: Shown }

/** The address, once a request to it has been answered; null while it is unasked, unanswered or refused, so the frame never opens on an address with no site. */
function useAnswering(address: string | null, attempt: number): string | null {
  const [answered, setAnswered] = useState<string | null>(null)
  useEffect(() => {
    setAnswered(null)
    if (!address) return
    let current = true
    fetch(address, { mode: 'no-cors', cache: 'no-store', referrerPolicy: 'no-referrer', credentials: 'omit' })
      .then(() => { if (current) setAnswered(address) }, () => {})
    return () => { current = false }
  }, [address, attempt])
  return answered
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function WebsiteBuilder({ site, pubs, chat, proposals }: {
  site: GardenSite; pubs: Publication[] | null; chat?: ChatPane | null; proposals?: ProposalSource | null
}) {
  const url = siteUrl(site, pubs)
  const ownHost = typeof window === 'undefined' ? '' : window.location.host
  const framed = url && hostOf(url) !== ownHost ? url : null
  const [reloads, setReloads] = useState(0)
  const live = useAnswering(framed, reloads)
  const [view, setView] = useState<'proposed' | 'live'>('proposed')
  const [step, setStep] = useState<Step>({ kind: proposals ? 'reading' : 'none' })
  const [list, setList] = useState<Proposal[]>([])
  const [names, setNames] = useState<Record<string, string>>({})

  async function show(source: ProposalSource, proposal: Proposal, page?: string) {
    setStep({ kind: 'proposed', shown: null, building: true })
    try {
      const [pages, targetHead] = await Promise.all([source.pages(proposal), source.targetHead(proposal)])
      const chosen = page ?? pages[0] ?? 'index.html'
      const preview = await buildPreview(await source.files(proposal), chosen)
      setStep({ kind: 'proposed', shown: { proposal, page: chosen, pages, preview, targetHead }, building: false })
    } catch (e) {
      setStep({ kind: 'proposed', shown: null, building: false, problem: messageOf(e) })
    }
  }

  async function read(source: ProposalSource) {
    setStep({ kind: 'reading' })
    try {
      await source.start()
      const found = await source.list()
      setList(found)
      if (!found.length) { setStep({ kind: 'none' }); return }
      setView('proposed')
      await show(source, found[0])
    } catch (e) {
      setStep({ kind: 'failed', message: messageOf(e) })
    }
  }

  useEffect(() => {
    if (!proposals) { setStep({ kind: 'none' }); return }
    read(proposals)
  }, [proposals])

  const awaitingNext = step.kind === 'none' || step.kind === 'approved'
  const approvedTicket = step.kind === 'approved' ? step.shown.proposal.ticket : null
  useEffect(() => {
    if (!proposals || !awaitingNext) return
    let current = true
    const timer = setInterval(() => {
      proposals.list().then((listed) => {
        const found = listed.filter((p) => p.ticket !== approvedTicket)
        if (!current || !found.length) return
        current = false
        setList(found)
        setView('proposed')
        show(proposals, found[0])
      }, () => {})
    }, CHAT_REFRESH_MS)
    return () => { current = false; clearInterval(timer) }
  }, [proposals, awaitingNext, approvedTicket])

  async function approve(shown: Shown) {
    if (!proposals?.approve) return
    setStep({ kind: 'approving', shown })
    try {
      const now = (await proposals.list()).find((p) => p.ticket === shown.proposal.ticket)
      if (!unchangedSinceShown(now, shown.proposal)) {
        if (now) { await show(proposals, now); setStep((s) => (s.kind === 'proposed' ? { ...s, problem: 'Changed. Review it again.' } : s)) }
        else setStep({ kind: 'none' })
        return
      }
      await proposals.approve(shown.proposal, shown.targetHead)
      setStep({ kind: 'approved', shown })
    } catch (e) {
      setStep({ kind: 'proposed', shown, building: false, problem: `Not approved: ${messageOf(e)}`, approveFailed: true })
    }
  }

  const shown = step.kind === 'proposed' || step.kind === 'approving' || step.kind === 'approved' ? step.shown : null
  const author = shown?.proposal.author
  useEffect(() => {
    if (!author || names[author] !== undefined) return
    let current = true
    const named = proposals?.name ? proposals.name(author).catch(() => null) : Promise.resolve(null)
    named.then((handle) => { if (current) setNames((n) => ({ ...n, [author]: handle ?? author })) })
    return () => { current = false }
  }, [author, names, proposals])
  const hasProposal = step.kind === 'proposed' || step.kind === 'approving'
  const showingProposed = (hasProposal && view === 'proposed') || step.kind === 'approved'

  return (
    <section className="builder" aria-label="Website builder">
      <h1 id="view-heading" tabIndex={-1} className="sr-only">Website</h1>
      <div className="builder-preview">
        <div className="builder-preview-bar">
          {hasProposal ? (
            <div className="builder-switch" role="group" aria-label="Site">
              <button type="button" aria-pressed={view === 'proposed'} onClick={() => setView('proposed')}>Proposed</button>
              <button type="button" aria-pressed={view === 'live'} onClick={() => setView('live')}>Live</button>
            </div>
          ) : null}
          {showingProposed && shown && shown.pages.length > 1 ? (
            <>
              <label htmlFor="builder-page" className="sr-only">Page</label>
              <select id="builder-page" className="builder-page" value={shown.page}
                onChange={(e) => proposals && show(proposals, shown.proposal, e.target.value)}>
                {shown.pages.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </>
          ) : null}
          {!showingProposed && live ? <span className="builder-preview-address">{live}</span> : null}
          {showingProposed && shown ? <span className="readers">{READERS}</span> : null}
          <span className="builder-preview-status" role="status">
            {step.kind === 'reading' ? 'Reading…' : step.kind === 'approved' ? 'Approved' : step.kind === 'failed' ? step.message
              : step.kind === 'proposed' && step.building ? 'Building the preview…' : step.kind === 'proposed' && step.problem ? step.problem : ''}
          </span>
          {showingProposed && shown?.preview.missing.length ? (
            <span className="builder-missing" title={shown.preview.missing.join('\n')}>{shown.preview.missing.length} not shown</span>
          ) : null}
          {showingProposed && step.kind === 'proposed' && step.approveFailed && shown && proposals?.elsewhere ? (
            <a className="builder-reload builder-elsewhere" href={proposals.elsewhere(shown.proposal)} target="_blank" rel="noopener noreferrer">Open on Tangled</a>
          ) : null}
          {showingProposed && author && names[author] ? <span className="builder-author">{names[author]}</span> : null}
          {step.kind === 'approved' ? null : showingProposed ? (
            <button type="button" className={btn('primary', { size: 'sm', disabled: !proposals?.approve || !shown || step.kind === 'approving' })}
              disabled={!proposals?.approve || !shown || step.kind === 'approving'} onClick={() => shown && approve(shown)}>
              {step.kind === 'approving' ? 'Approving…' : 'Approve'}
            </button>
          ) : framed ? (
            <button type="button" className="builder-reload" onClick={() => setReloads((n) => n + 1)}>Reload</button>
          ) : null}
        </div>
        {showingProposed ? (
          shown ? (
            <iframe key={`${shown.proposal.head}:${shown.page}`} className="builder-frame" srcDoc={shown.preview.html}
              title="Proposed site preview" sandbox={PREVIEW_SANDBOX} referrerPolicy="no-referrer" />
          ) : <p className="builder-empty muted">{step.kind === 'proposed' && step.problem ? 'No preview' : '…'}</p>
        ) : live ? (
          <iframe key={reloads} className="builder-frame" src={live} title={`${hostOf(live)} preview`}
            sandbox="allow-scripts allow-same-origin allow-popups allow-forms" referrerPolicy="no-referrer" />
        ) : <p className="builder-empty muted">No website</p>}
        {list.length > 1 && hasProposal ? (
          <div className="builder-proposals">
            <label htmlFor="builder-proposal">Change</label>
            <select id="builder-proposal" className="ipt" value={shown?.proposal.ticket ?? ''}
              onChange={(e) => { const p = list.find((x) => x.ticket === e.target.value); if (p && proposals) { setView('proposed'); show(proposals, p) } }}>
              {list.map((p) => <option key={p.ticket} value={p.ticket}>{p.title || p.ticket.split('/').pop()}</option>)}
            </select>
          </div>
        ) : null}
      </div>
      <Chat site={site} chat={chat} />
    </section>
  )
}

const CHAT_REFRESH_MS = 15000

function Chat({ site, chat }: { site: GardenSite; chat?: ChatPane | null }) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [draft, setDraft] = useState('')
  const [state, setState] = useState<{ busy: boolean; error?: string }>({ busy: false })
  const end = useRef<HTMLDivElement>(null)
  const agents = site.agents.filter((a) => a.startsWith('did:'))
  const agentKey = agents.join(' ')
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [messages.length])
  useEffect(() => {
    if (!chat) return
    let stop = false
    const load = () => readChat(chat.transport, agents).then((m) => { if (!stop) setMessages(m) }, () => {})
    load()
    const timer = setInterval(load, CHAT_REFRESH_MS)
    return () => { stop = true; clearInterval(timer) }
  }, [chat, agentKey])
  const connected = !!chat && agents.length > 0
  const byUri = new Map(messages.map((m) => [m.uri, m]))
  async function send(e: FormEvent) {
    e.preventDefault()
    const text = draft.trim()
    if (!text || !chat || !connected || state.busy) return
    setState({ busy: true })
    try {
      await chat.transport.ensureSpace()
      await chat.transport.send(chatRecord(text, agents[0]))
      setDraft('')
      setMessages(await readChat(chat.transport, agents))
      setState({ busy: false })
    } catch (err) {
      const scope = err instanceof ChatError && err.code === 'ScopeMissingError'
      setState({ busy: false, error: scope ? NOT_ALLOWED : err instanceof Error ? err.message : String(err) })
    }
  }
  return (
    <aside className="builder-chat" aria-label="Chat">
      <div className="builder-chat-head">
        <h2>Chat</h2>
        <span className="builder-chat-agents">
          {site.agents.map((a) => <span key={a} className="garden-band-agent" title={a}>{initialsOf(a)}</span>)}
        </span>
      </div>
      <div className="builder-chat-log" role="log" aria-live="polite">
        {messages.map((m) => {
          const mine = m.from === chat?.transport.owner
          const parent = m.parent ? byUri.get(m.parent) : undefined
          return (
            <div key={m.uri} className={`chat-message ${mine ? 'chat-mine' : 'chat-theirs'}`}>
              {mine ? null : <span className="chat-from" title={m.from}>{initialsOf(m.from)}</span>}
              {parent && !mine ? <span className="chat-quote">{parent.text.slice(0, 80)}</span> : null}
              <p>{m.text}</p>
            </div>
          )
        })}
        {state.busy ? <p className="muted chat-status" role="status">…</p> : null}
        {state.error ? <p className="ipt-error-message" role="status">{state.error}</p> : null}
        {!connected ? <p className="muted chat-status" role="status">{agents.length ? 'Not connected' : 'No agents'}</p> : null}
        <div ref={end} />
      </div>
      <form className="builder-chat-form" onSubmit={send}>
        <label htmlFor="chat-input" className="sr-only">Message</label>
        <textarea id="chat-input" className="ipt" rows={2} value={draft} disabled={!connected}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit() } }} />
        <button type="submit" className={btn('primary', { disabled: !connected || !draft.trim() || state.busy })} disabled={!connected || !draft.trim() || state.busy}>Send</button>
      </form>
    </aside>
  )
}

export type RepositoryWriter = {
  allowed: boolean | null
  /** Aborting `signal` stops further asks of a busy server; an ask already sent still finishes. */
  create: (name: string, description: string, signal: AbortSignal) => Promise<void>
}

export type PublicationWriter = { allowed: boolean | null; create: (p: NewPublication) => Promise<string> }

export type MemberWriter = { add: (id: string) => Promise<string>; remove: (did: string) => Promise<void> }

/** `save` answers false, having written nothing, when the settings were changed elsewhere; the changes are then on screen. */
export type SettingsSaver = { save: (site: GardenSite) => Promise<boolean> }

export function GardenSettings({ title, site, pubs, repos, onChange, writer, members, publisher, saver }: {
  title: string; site: GardenSite; pubs: Publication[] | null; repos: Repository[] | null
  onChange: (edit: (newest: GardenSite) => GardenSite) => void; writer?: RepositoryWriter; members?: MemberWriter; publisher?: PublicationWriter; saver?: SettingsSaver
}) {
  const [agent, setAgent] = useState('')
  const [saving, setSaving] = useState<{ state: 'idle' | 'busy' | 'saved' | 'elsewhere' } | { state: 'failed'; error: string }>({ state: 'idle' })
  const saveKey = `${site.domain}|${site.publication ?? ''}|${site.repository ? `${site.repository.owner}/${site.repository.name}` : ''}`
  useEffect(() => { setSaving((s) => (s.state === 'busy' || s.state === 'elsewhere' ? s : { state: 'idle' })) }, [saveKey])
  const onScreen = useRef(saveKey)
  onScreen.current = saveKey
  async function save() {
    if (!saver || saving.state === 'busy') return
    setSaving({ state: 'busy' })
    try {
      const saved = await saver.save({ ...site, domain: domainOf(site.domain) })
      setSaving({ state: !saved ? 'elsewhere' : onScreen.current === saveKey ? 'saved' : 'idle' })
    } catch (err) {
      setSaving({ state: 'failed', error: err instanceof Error ? err.message : String(err) })
    }
  }
  const set = (field: Partial<GardenSite>) => onChange((s) => ({ ...s, ...field }))
  const withAgent = (id: string) => onChange((s) => (s.agents.includes(id) ? s : { ...s, agents: [...s.agents, id] }))
  const withoutAgent = (id: string) => onChange((s) => ({ ...s, agents: s.agents.filter((x) => x !== id) }))
  const [memberState, setMemberState] = useState<{ busy: boolean; error?: string }>({ busy: false })
  const confirmed = (repos ?? []).filter((r) => r.confirmed)
  const repoValue = site.repository ? `${site.repository.owner}/${site.repository.name}` : ''
  async function addAgent(e: FormEvent) {
    e.preventDefault()
    const id = agent.trim().replace(/^@/, '')
    if (!id || site.agents.includes(id) || memberState.busy) return
    if (!members) { withAgent(id); setAgent(''); return }
    setMemberState({ busy: true })
    try {
      withAgent(await members.add(id))
      setAgent('')
      setMemberState({ busy: false })
    } catch (err) { setMemberState({ busy: false, error: err instanceof Error ? err.message : String(err) }) }
  }
  async function removeAgent(a: string) {
    if (!members) { withoutAgent(a); return }
    setMemberState({ busy: true })
    try { await members.remove(a); withoutAgent(a); setMemberState({ busy: false }) } catch (err) {
      setMemberState({ busy: false, error: err instanceof Error ? err.message : String(err) })
    }
  }
  return (
    <section className="home garden-settings">
      <h1 id="view-heading" tabIndex={-1}>{title} settings</h1>
      <div className="settings-field">
        <label htmlFor="garden-domain">Domain</label>
        <input id="garden-domain" className="ipt" placeholder="example.com" value={site.domain} inputMode="url" autoComplete="off" spellCheck={false}
          onChange={(e) => set({ domain: e.target.value })} onBlur={(e) => set({ domain: domainOf(e.target.value) })} />
      </div>
      <div className="settings-field">
        <label htmlFor="garden-publication">Publication</label>
        <select id="garden-publication" className="ipt" value={site.publication ?? ''} disabled={pubs === null}
          onChange={(e) => set({ publication: e.target.value || null })}>
          <option value="">None</option>
          {(pubs ?? []).map((p) => <option key={p.uri} value={p.uri}>{hostOf(p.url)} · {p.name}</option>)}
        </select>
        {publisher ? <NewPublicationForm writer={publisher} domain={domainOf(site.domain)} onMade={(uri) => set({ publication: uri })} /> : null}
      </div>
      <div className="settings-field">
        <label htmlFor="garden-repository">Repository</label>
        <select id="garden-repository" className="ipt" value={repoValue} disabled={repos === null} aria-describedby={repoValue ? 'garden-repository-readers' : undefined}
          onChange={(e) => {
            const r = confirmed.find((x) => `${x.owner}/${x.name}` === e.target.value)
            set({ repository: r ? { owner: r.owner, name: r.name } : null })
          }}>
          <option value="">None</option>
          {confirmed.map((r) => <option key={`${r.owner}/${r.name}`} value={`${r.owner}/${r.name}`}>{r.name}</option>)}
        </select>
        {repoValue ? <span id="garden-repository-readers" className="readers">{READERS}</span> : null}
        {writer ? <NewRepository writer={writer} suggested={domainOf(site.domain)} /> : null}
      </div>
      {saver ? (
        <div className="settings-save">
          <button type="button" className={btn('primary', { disabled: saving.state === 'busy' })} disabled={saving.state === 'busy'} onClick={save}>{saving.state === 'busy' ? 'Saving…' : 'Save'}</button>
          <span role="status" className={saving.state === 'failed' || saving.state === 'elsewhere' ? 'ipt-error-message' : 'muted'}>
            {saving.state === 'saved' ? 'Saved' : saving.state === 'elsewhere' ? 'Not saved: changed elsewhere' : saving.state === 'failed' ? `Not saved: ${saving.error}` : null}
          </span>
        </div>
      ) : null}
      <fieldset className="settings-field">
        <legend>Agents</legend>
        {site.agents.length ? (
          <ul className="settings-agents">
            {site.agents.map((a) => (
              <li key={a}>
                <span className="garden-band-agent" aria-hidden="true">{initialsOf(a)}</span>
                <code>{a}</code>
                <button type="button" className="builder-reload" aria-label={`Remove ${a}`}
                  disabled={memberState.busy} onClick={() => removeAgent(a)}>Remove</button>
              </li>
            ))}
          </ul>
        ) : <p className="muted">None</p>}
        <form className="settings-add" onSubmit={addAgent}>
          <label htmlFor="garden-agent" className="sr-only">Agent id</label>
          <input id="garden-agent" className="ipt" placeholder="did:plc:… or handle" value={agent} onChange={(e) => setAgent(e.target.value)}
            autoComplete="off" spellCheck={false} />
          <button type="submit" className={btn()} disabled={!agent.trim() || memberState.busy}>{memberState.busy ? 'Adding…' : 'Add'}</button>
        </form>
        {memberState.error ? <p className="ipt-error-message" role="status">{memberState.error}</p> : null}
      </fieldset>
      <nav className="settings-links" aria-label="Garden">
        <a href="#/publications">Publications</a>
        <a href="#/repositories">Repositories</a>
        <a href="#/automations">Automations</a>
      </nav>
    </section>
  )
}

function NewPublicationForm({ writer, domain, onMade }: { writer: PublicationWriter; domain: string; onMade: (uri: string) => void }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<NewPublication>({ name: '', url: '', description: '' })
  const [state, setState] = useState<{ busy: boolean; error?: string }>({ busy: false })
  if (!open) return <p><button type="button" className="builder-reload" onClick={() => { setDraft({ name: '', url: domain ? `https://${domain}` : '', description: '' }); setOpen(true) }}>New publication</button></p>
  const problem = checkPublication(draft)
  return (
    <form className="settings-subform" aria-label="New publication" onSubmit={async (e) => {
      e.preventDefault()
      if (problem || state.busy || !writer.allowed) return
      setState({ busy: true })
      try { onMade(await writer.create(draft)); setOpen(false); setState({ busy: false }) } catch (err) { setState({ busy: false, error: err instanceof Error ? err.message : String(err) }) }
    }}>
      <label htmlFor="new-pub-name">Name</label>
      <input id="new-pub-name" className="ipt" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} autoComplete="off" />
      <label htmlFor="new-pub-url">Web address</label>
      <input id="new-pub-url" className="ipt" value={draft.url} placeholder="https://example.com" inputMode="url" autoCapitalize="none" spellCheck={false} onChange={(e) => setDraft({ ...draft, url: e.target.value })} />
      <label htmlFor="new-pub-description">Description</label>
      <input id="new-pub-description" className="ipt" value={draft.description ?? ''} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
      {(draft.name || draft.url) && problem ? <p className="ipt-error-message" role="status">{problem}</p> : null}
      {state.error || writer.allowed === false ? <p className="ipt-error-message" role="status">{state.error ?? NOT_ALLOWED}</p> : null}
      <div className="settings-actions">
        <button type="button" className={btn()} onClick={() => { setOpen(false); setState({ busy: false }) }}>Cancel</button>
        <button type="submit" className={btn('primary', { disabled: !!problem || state.busy || !writer.allowed })} disabled={!!problem || state.busy || !writer.allowed}>{state.busy ? 'Creating…' : 'Create'}</button>
      </div>
    </form>
  )
}

/** Garden makes and reads only public repositories. */
const READERS = 'Public on Tangled'

function NewRepository({ writer, suggested }: { writer: RepositoryWriter; suggested: string }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [state, setState] = useState<{ busy: boolean; error?: string }>({ busy: false })
  const creating = useRef<AbortController | null>(null)
  if (!open) return <p><button type="button" className="builder-reload" onClick={() => { setName(suggested); setOpen(true) }}>New repository</button></p>
  const problem = repositoryNameProblem(name.trim())
  return (
    <form className="settings-subform" aria-label="New repository" onSubmit={async (e) => {
      e.preventDefault()
      if (problem || state.busy || !writer.allowed) return
      const { signal } = creating.current = new AbortController()
      setState({ busy: true })
      let error: string | undefined
      try { await writer.create(name.trim(), description, signal) } catch (err) { error = err instanceof Error ? err.message : String(err) }
      if (signal.aborted) return
      if (!error) setOpen(false)
      setState({ busy: false, error })
    }}>
      <label htmlFor="new-repo-name">Name</label>
      <input id="new-repo-name" className="ipt" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" spellCheck={false} />
      <label htmlFor="new-repo-description">Description</label>
      <input id="new-repo-description" className="ipt" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={140} />
      <p className="readers">{READERS}</p>
      {name && problem ? <p className="ipt-error-message" role="status">{problem}</p> : null}
      {state.error || writer.allowed === false ? <p className="ipt-error-message" role="status">{state.error ?? NOT_ALLOWED}</p> : null}
      <div className="settings-actions">
        <button type="button" className={btn()} onClick={() => { creating.current?.abort(); setOpen(false); setState({ busy: false }) }}>Cancel</button>
        <button type="submit" className={btn('primary', { disabled: !!problem || state.busy || !writer.allowed })} disabled={!!problem || state.busy || !writer.allowed}>{state.busy ? 'Creating…' : 'Create'}</button>
      </div>
    </form>
  )
}
