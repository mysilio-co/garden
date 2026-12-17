'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CogIcon, ExternalLinkIcon } from '@heroicons/react/outline'
import { btn } from './legacy/buttons'
import type { Publication } from '@/lib/publish'
import type { Repository } from '@/lib/tangled'
import { repositoryHash } from '@/lib/tangled-routes'

export type GardenSite = {
  domain: string
  publication: string | null
  repository: { owner: string; name: string } | null
  agents: string[]
}

export const noSite: GardenSite = { domain: '', publication: null, repository: null, agents: [] }

export type ChatMessage = { id: string; from: string; text: string; at: string; mine: boolean }

export type ChatBackend = { send: (site: GardenSite, text: string) => Promise<ChatMessage[]> }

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

export function GardenBand({ title, site, pubs, mode, onMode, settingsHref, settingsCurrent }: {
  title: string; site: GardenSite; pubs: Publication[] | null; mode: GardenMode | null
  onMode: (mode: GardenMode) => void; settingsHref: string; settingsCurrent: boolean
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
            {url ? <span className="garden-band-deploy"><span className="muted">Last deploy</span> <span>—</span></span> : null}
            {site.agents.length ? (
              <span className="garden-band-agents" aria-label={`${site.agents.length} ${site.agents.length === 1 ? 'agent' : 'agents'}`}>
                {site.agents.slice(0, 5).map((a) => <span key={a} className="garden-band-agent" title={a}>{initialsOf(a)}</span>)}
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

export function WebsiteBuilder({ site, pubs, chat }: { site: GardenSite; pubs: Publication[] | null; chat?: ChatBackend }) {
  const url = siteUrl(site, pubs)
  const [reloads, setReloads] = useState(0)
  return (
    <section className="builder" aria-label="Website builder">
      <h1 id="view-heading" tabIndex={-1} className="sr-only">Website</h1>
      <div className="builder-preview">
        {url ? (
          <>
            <div className="builder-preview-bar">
              <span className="builder-preview-address">{url}</span>
              <button type="button" className="builder-reload" onClick={() => setReloads((n) => n + 1)}>Reload</button>
            </div>
            <iframe key={reloads} className="builder-frame" src={url} title={`${hostOf(url)} preview`}
              sandbox="allow-scripts allow-same-origin allow-popups allow-forms" referrerPolicy="no-referrer" />
          </>
        ) : <p className="builder-empty muted">No website</p>}
      </div>
      <Chat site={site} chat={chat} />
    </section>
  )
}

function Chat({ site, chat }: { site: GardenSite; chat?: ChatBackend }) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [draft, setDraft] = useState('')
  const [state, setState] = useState<{ busy: boolean; error?: string }>({ busy: false })
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [messages.length])
  const connected = !!chat && site.agents.length > 0
  async function send(e: FormEvent) {
    e.preventDefault()
    const text = draft.trim()
    if (!text || !chat || state.busy) return
    const mine: ChatMessage = { id: `me-${Date.now()}`, from: 'you', text, at: new Date().toISOString(), mine: true }
    setMessages((m) => [...m, mine])
    setDraft('')
    setState({ busy: true })
    try {
      const replies = await chat.send(site, text)
      setMessages((m) => [...m, ...replies])
      setState({ busy: false })
    } catch (err) {
      setState({ busy: false, error: err instanceof Error ? err.message : String(err) })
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
        {messages.map((m) => (
          <div key={m.id} className={`chat-message ${m.mine ? 'chat-mine' : 'chat-theirs'}`}>
            {m.mine ? null : <span className="chat-from">{m.from}</span>}
            <p>{m.text}</p>
          </div>
        ))}
        {state.busy ? <p className="muted chat-status" role="status">…</p> : null}
        {state.error ? <p className="ipt-error-message" role="status">{state.error}</p> : null}
        {!connected ? <p className="muted chat-status" role="status">{site.agents.length ? 'Not connected' : 'No agents'}</p> : null}
        <div ref={end} />
      </div>
      <form className="builder-chat-form" onSubmit={send}>
        <label htmlFor="chat-input" className="sr-only">Message</label>
        <textarea id="chat-input" className="ipt" rows={2} value={draft} disabled={!connected}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit() } }} />
        <button type="submit" className={btn('primary', { disabled: !connected || !draft.trim() })} disabled={!connected || !draft.trim()}>Send</button>
      </form>
    </aside>
  )
}

export function GardenSettings({ title, site, pubs, repos, onChange }: {
  title: string; site: GardenSite; pubs: Publication[] | null; repos: Repository[] | null
  onChange: (site: GardenSite) => void
}) {
  const [agent, setAgent] = useState('')
  const confirmed = (repos ?? []).filter((r) => r.confirmed)
  const repoValue = site.repository ? `${site.repository.owner}/${site.repository.name}` : ''
  function addAgent(e: FormEvent) {
    e.preventDefault()
    const id = agent.trim().replace(/^@/, '')
    if (!id || site.agents.includes(id)) return
    onChange({ ...site, agents: [...site.agents, id] })
    setAgent('')
  }
  return (
    <section className="home garden-settings">
      <h1 id="view-heading" tabIndex={-1}>{title} settings</h1>
      <div className="settings-field">
        <label htmlFor="garden-domain">Domain</label>
        <input id="garden-domain" className="ipt" placeholder="example.com" value={site.domain} inputMode="url" autoComplete="off" spellCheck={false}
          onChange={(e) => onChange({ ...site, domain: e.target.value })} onBlur={(e) => onChange({ ...site, domain: domainOf(e.target.value) })} />
      </div>
      <div className="settings-field">
        <label htmlFor="garden-publication">Publication</label>
        <select id="garden-publication" className="ipt" value={site.publication ?? ''} disabled={pubs === null}
          onChange={(e) => onChange({ ...site, publication: e.target.value || null })}>
          <option value="">None</option>
          {(pubs ?? []).map((p) => <option key={p.uri} value={p.uri}>{hostOf(p.url)} · {p.name}</option>)}
        </select>
      </div>
      <div className="settings-field">
        <label htmlFor="garden-repository">Repository</label>
        <select id="garden-repository" className="ipt" value={repoValue} disabled={repos === null}
          onChange={(e) => {
            const r = confirmed.find((x) => `${x.owner}/${x.name}` === e.target.value)
            onChange({ ...site, repository: r ? { owner: r.owner, name: r.name } : null })
          }}>
          <option value="">None</option>
          {confirmed.map((r) => <option key={`${r.owner}/${r.name}`} value={`${r.owner}/${r.name}`}>{r.name}</option>)}
        </select>
      </div>
      <fieldset className="settings-field">
        <legend>Agents</legend>
        {site.agents.length ? (
          <ul className="settings-agents">
            {site.agents.map((a) => (
              <li key={a}>
                <span className="garden-band-agent" aria-hidden="true">{initialsOf(a)}</span>
                <code>{a}</code>
                <button type="button" className={btn('transparent', { size: 'sm' })} aria-label={`Remove ${a}`}
                  onClick={() => onChange({ ...site, agents: site.agents.filter((x) => x !== a) })}>Remove</button>
              </li>
            ))}
          </ul>
        ) : <p className="muted">None</p>}
        <form className="settings-add" onSubmit={addAgent}>
          <label htmlFor="garden-agent" className="sr-only">Agent id</label>
          <input id="garden-agent" className="ipt" placeholder="did:plc:… or handle" value={agent} onChange={(e) => setAgent(e.target.value)}
            autoComplete="off" spellCheck={false} />
          <button type="submit" className={btn()} disabled={!agent.trim()}>Add</button>
        </form>
      </fieldset>
      <nav className="settings-links" aria-label="Garden">
        <a href="#/publications">Publications</a>
        <a href="#/repositories">Repositories</a>
        <a href="#/automations">Automations</a>
      </nav>
    </section>
  )
}
