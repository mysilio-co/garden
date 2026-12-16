'use client'

import { useEffect, useState } from 'react'
import { FolderIcon, DocumentTextIcon } from '@heroicons/react/outline'
import {
  firstLine, getFile, getIssue, getTree, listBranches, listCommits, listAllIssues, listDeclarations, openRepository, publicPds,
  readDeclaration, type Branches, type Commit, type Fetcher, type FileContent, type PdsFetcher, type Repository, type TreeEntry,
} from '@/lib/tangled'
import { repositoryHash, type RepositoryRoute } from '@/lib/tangled-routes'
import { useObjectUrl } from './legacy/CoverImage'
import { btn, textLink } from './legacy/buttons'

const PLC_DIRECTORY = process.env.NEXT_PUBLIC_PLC_DIRECTORY || 'https://plc.directory'
export const publicFetch: Fetcher = (url) => fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' })

type Loaded<T> = { state: 'loading' } | { state: 'ready'; value: T } | { state: 'failed'; message: string }
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

function useLoaded<T>(load: (() => Promise<T>) | null, deps: unknown[]): Loaded<T> {
  const [loaded, setLoaded] = useState<Loaded<T>>({ state: 'loading' })
  useEffect(() => {
    if (!load) return
    let live = true
    setLoaded({ state: 'loading' })
    load().then((value) => { if (live) setLoaded({ state: 'ready', value }) }, (e) => { if (live) setLoaded({ state: 'failed', message: messageOf(e) }) })
    return () => { live = false }
  }, deps)
  return loaded
}

export async function listRepositories(pds: PdsFetcher, owner: string, fetcher: Fetcher = publicFetch): Promise<Repository[]> {
  const declarations = await listDeclarations(pds, owner)
  return Promise.all(declarations.map((d) => openRepository(owner, d, PLC_DIRECTORY, fetcher)))
}

const shortDate = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) }
const hostOf = (url: string | null) => { if (!url) return ''; try { return new URL(url).host } catch { return url } }
const sizeOf = (n: number) => (n < 1024 ? `${n} bytes` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)

export function RepositoriesView({ owner, repos }: { owner: string; repos: Loaded<Repository[]> }) {
  return (
    <section className="home repos">
      <h1 id="view-heading" tabIndex={-1}>Repositories</h1>
      <p>Your Tangled repositories. Your account holds a claim to each one, and its code and issues are kept on a knot. Garden only reads them.</p>
      {repos.state === 'loading' ? <p className="muted" role="status">Reading your repositories…</p> : null}
      {repos.state === 'failed' ? <p className="note-banner" role="alert">Garden couldn&apos;t read your repositories. {repos.message}</p> : null}
      {repos.state === 'ready' && repos.value.length === 0 ? <p className="muted">Your account has no Tangled repositories yet.</p> : null}
      {repos.state === 'ready' && repos.value.length ? (
        <ul className="pub-list repo-list">
          {repos.value.map((r) => (
            <li key={r.name}>
              {r.confirmed
                ? <a className={`${textLink} font-semibold`} href={repositoryHash({ owner, name: r.name, tab: 'files', ref: null, path: '' })}>{r.name}</a>
                : <span className="font-semibold">{r.name}</span>}
              {r.knot ? <span className="muted"> on {hostOf(r.knot)}</span> : null}
              {r.description ? <p className="repo-description">{r.description}</p> : null}
              {r.problem ? <p className="muted">{r.problem}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}

type Opened = { repo: Repository; branches: Branches }

async function openFor(route: { owner: string; name: string }, ownPds: PdsFetcher | null, fetcher: Fetcher): Promise<Opened> {
  const pds = ownPds ?? await publicPds(route.owner, PLC_DIRECTORY, fetcher)
  const declaration = await readDeclaration(pds, route.owner, route.name)
  if (!declaration) throw new Error(`No repository named ${route.name} is declared by this account.`)
  const repo = await openRepository(route.owner, declaration, PLC_DIRECTORY, fetcher)
  if (!repo.knot || !repo.confirmed) throw new Error(repo.problem ?? "The repository's knot couldn't be found.")
  return { repo, branches: await listBranches(repo.knot, repo.repoDid, fetcher) }
}

export function RepositoryView({ route, ownPds, fetcher = publicFetch }: { route: RepositoryRoute; ownPds: PdsFetcher | null; fetcher?: Fetcher }) {
  const opened = useLoaded(() => openFor(route, ownPds, fetcher), [route.owner, route.name])
  const filesHash = (ref: string | null, path = '') => repositoryHash({ owner: route.owner, name: route.name, tab: 'files', ref, path })
  const issuesHash = repositoryHash({ owner: route.owner, name: route.name, tab: 'issues' })
  const onIssues = route.tab === 'issues' || route.tab === 'issue'
  return (
    <section className="home repo">
      <h1 id="view-heading" tabIndex={-1}>{route.name}</h1>
      {opened.state === 'loading' ? <p className="muted" role="status">Opening the repository…</p> : null}
      {opened.state === 'failed' ? <p className="note-banner" role="alert">Garden couldn&apos;t open this repository. {opened.message}</p> : null}
      {opened.state === 'ready' ? (
        <>
          {opened.value.repo.description ? <p>{opened.value.repo.description}</p> : null}
          <p className="muted">Kept on the knot at {hostOf(opened.value.repo.knot)}. Garden only reads it.</p>
          <nav className="repo-tabs" aria-label="Repository">
            <a href={filesHash(null)} aria-current={onIssues ? undefined : 'page'} className={btn(onIssues ? 'filled' : 'primary', { size: 'sm' })}>Files</a>
            <a href={issuesHash} aria-current={onIssues ? 'page' : undefined} className={btn(onIssues ? 'primary' : 'filled', { size: 'sm' })}>Issues</a>
          </nav>
          {route.tab === 'files' || route.tab === 'file' ? (
            <Files key={`${route.tab}:${route.ref}:${route.path}`} route={route} opened={opened.value} fetcher={fetcher} filesHash={filesHash} />
          ) : null}
          {route.tab === 'issues' ? <Issues opened={opened.value} fetcher={fetcher} route={route} /> : null}
          {route.tab === 'issue' ? <OneIssue opened={opened.value} fetcher={fetcher} number={route.number} back={issuesHash} /> : null}
        </>
      ) : null}
    </section>
  )
}

function Breadcrumbs({ name, ref, path, filesHash }: { name: string; ref: string; path: string; filesHash: (ref: string | null, path?: string) => string }) {
  const parts = path ? path.split('/') : []
  return (
    <nav aria-label="Path" className="repo-path">
      <a className={textLink} href={filesHash(ref)}>{name}</a>
      {parts.map((p, i) => (
        <span key={i}>
          {' / '}
          {i === parts.length - 1 ? <span aria-current="page">{p}</span> : <a className={textLink} href={filesHash(ref, parts.slice(0, i + 1).join('/'))}>{p}</a>}
        </span>
      ))}
    </nav>
  )
}

function CommitLine({ commit }: { commit: Commit | undefined }) {
  if (!commit) return null
  return (
    <p className="repo-commit muted">
      Last change: <span className="repo-commit-message">{firstLine(commit.message)}</span>
      {commit.author.name ? ` · ${commit.author.name}` : ''}{commit.author.when ? ` · ${shortDate(commit.author.when)}` : ''}
      {' · '}<code>{commit.hash.slice(0, 8)}</code>
    </p>
  )
}

function Files({ route, opened, fetcher, filesHash }: {
  route: Extract<RepositoryRoute, { tab: 'files' | 'file' }>; opened: Opened; fetcher: Fetcher; filesHash: (ref: string | null, path?: string) => string
}) {
  const { repo, branches } = opened
  const knot = repo.knot as string
  const ref = route.ref ?? branches.defaultBranch ?? branches.names[0] ?? 'HEAD'
  const folder = route.tab === 'files' ? route.path : route.path.split('/').slice(0, -1).join('/')
  const tree = useLoaded(route.tab === 'files' ? () => getTree(knot, repo.repoDid, ref, folder, fetcher) : null, [])
  const file = useLoaded(route.tab === 'file' ? () => getFile(knot, repo.repoDid, ref, route.path, fetcher) : null, [])
  const latest = useLoaded(route.tab === 'file' ? () => listCommits(knot, repo.repoDid, ref, 1, fetcher) : null, [])
  const choices = branches.names.includes(ref) ? branches.names : [ref, ...branches.names]
  return (
    <div className="repo-files">
      <div className="repo-bar">
        <label htmlFor="repo-branch" className="text-sm font-medium">Branch</label>
        <select id="repo-branch" className="ipt repo-branch" value={ref} onChange={(e) => { window.location.hash = filesHash(e.target.value, route.tab === 'files' ? route.path : folder) }}>
          {choices.map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
        {branches.total > branches.names.length ? <span className="muted text-sm">The first {branches.names.length} of {branches.total} branches.</span> : null}
      </div>
      <Breadcrumbs name={repo.name} ref={ref} path={route.path} filesHash={filesHash} />
      {route.tab === 'files' ? (
        <>
          {tree.state === 'loading' ? <p className="muted" role="status">Reading the files…</p> : null}
          {tree.state === 'failed' ? <p className="note-banner" role="alert">Garden couldn&apos;t read this folder. {tree.message}</p> : null}
          {tree.state === 'ready' ? (
            <>
              <CommitLine commit={tree.value.lastCommit} />
              {tree.value.entries.length === 0 ? <p className="muted">This folder is empty.</p> : (
                <ul className="repo-tree">
                  {tree.value.entries.map((e) => {
                    const path = folder ? `${folder}/${e.name}` : e.name
                    const href = e.isFolder ? filesHash(ref, path) : repositoryHash({ owner: route.owner, name: route.name, tab: 'file', ref, path })
                    const Icon = e.isFolder ? FolderIcon : DocumentTextIcon
                    return (
                      <li key={e.name}>
                        <Icon className="repo-icon" aria-hidden="true" />
                        <a className={textLink} href={href}>{e.name}{e.isFolder ? <span className="sr-only"> (folder)</span> : null}</a>
                        {e.lastCommit ? <span className="muted repo-entry-commit">{firstLine(e.lastCommit.message)}</span> : null}
                        {e.lastCommit?.author.when ? <span className="muted repo-entry-date">{shortDate(e.lastCommit.author.when)}</span> : null}
                      </li>
                    )
                  })}
                </ul>
              )}
            </>
          ) : null}
        </>
      ) : (
        <>
          {latest.state === 'ready' ? <CommitLine commit={latest.value[0]} /> : null}
          {file.state === 'loading' ? <p className="muted" role="status">Reading the file…</p> : null}
          {file.state === 'failed' ? <p className="note-banner" role="alert">Garden couldn&apos;t read this file. {file.message}</p> : null}
          {file.state === 'ready' ? <FileBody path={route.path} content={file.value} /> : null}
        </>
      )}
    </div>
  )
}

function FileBody({ path, content }: { path: string; content: FileContent }) {
  const url = useObjectUrl(content.kind === 'image' ? content.blob : undefined)
  if (content.kind === 'image') return url ? <img className="repo-image" src={url} alt={`The image ${path.split('/').pop()}`} /> : null
  if (content.kind === 'binary') return <p className="muted">This file isn&apos;t text ({sizeOf(content.size)}), so Garden doesn&apos;t show it.</p>
  return (
    <>
      <pre className="repo-text" tabIndex={0} aria-label={`The text of ${path.split('/').pop()}`}><code>{content.text}</code></pre>
      {content.truncated ? <p className="muted">Garden shows the first 200,000 characters of this file.</p> : null}
    </>
  )
}

function stateLabel(state: string) {
  return state === 'open' ? 'Open' : state === 'completed' ? 'Completed' : state === 'closed' ? 'Closed' : state
}

function Issues({ opened, fetcher, route }: { opened: Opened; fetcher: Fetcher; route: RepositoryRoute }) {
  const { repo } = opened
  const read = useLoaded(() => listAllIssues(repo.knot as string, repo.repoDid, fetcher), [])
  const shown = read.state === 'ready' ? read.value.issues : []
  const open = shown.filter((i) => i.state === 'open').length
  return (
    <div className="repo-issues">
      {read.state === 'loading' ? <p className="muted" role="status">Reading the issues…</p> : null}
      {read.state === 'failed' ? <p className="note-banner" role="alert">Garden couldn&apos;t read the issues. {read.message}</p> : null}
      {read.state === 'ready' && shown.length === 0 ? <p className="muted">This repository has no issues.</p> : null}
      {shown.length ? (
        <>
          <p className="muted">{open} open, {shown.length - open} closed{read.state === 'ready' && !read.value.complete ? `, among the first ${shown.length} Garden read` : ''}.</p>
          <ul className="repo-issue-list">
            {shown.map((i) => (
              <li key={i.uri}>
                <span className={`repo-state repo-state-${i.state === 'open' ? 'open' : 'closed'}`}>{stateLabel(i.state)}</span>
                <a className={textLink} href={repositoryHash({ owner: route.owner, name: route.name, tab: 'issue', number: i.number })}>{i.title || 'Untitled issue'}</a>
                <span className="muted"> #{i.number}{i.createdAt ? ` · ${shortDate(i.createdAt)}` : ''}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  )
}

function OneIssue({ opened, fetcher, number, back }: { opened: Opened; fetcher: Fetcher; number: string; back: string }) {
  const { repo } = opened
  const issue = useLoaded(() => getIssue(repo.knot as string, repo.repoDid, number, fetcher), [number])
  return (
    <article className="repo-issue">
      <p><a className={textLink} href={back}>All issues</a></p>
      {issue.state === 'loading' ? <p className="muted" role="status">Reading the issue…</p> : null}
      {issue.state === 'failed' ? <p className="note-banner" role="alert">Garden couldn&apos;t read this issue. {issue.message}</p> : null}
      {issue.state === 'ready' && !issue.value ? <p className="muted">This repository has no issue #{number}.</p> : null}
      {issue.state === 'ready' && issue.value ? (
        <>
          <h2>{issue.value.title || 'Untitled issue'} <span className="muted">#{issue.value.number}</span></h2>
          <p><span className={`repo-state repo-state-${issue.value.state === 'open' ? 'open' : 'closed'}`}>{stateLabel(issue.value.state)}</span>
            {issue.value.createdAt ? <span className="muted"> Opened {shortDate(issue.value.createdAt)}</span> : null}</p>
          {issue.value.body ? <div className="repo-issue-body">{issue.value.body}</div> : <p className="muted">No description.</p>}
          <p className="muted">Comments aren&apos;t shown in Garden yet.</p>
        </>
      ) : null}
    </article>
  )
}
