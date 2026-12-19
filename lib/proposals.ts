import { MANIFEST, TICKET, knotEndpoint, listCommits, resolveDid, type Fetcher } from './tangled'
import type { ChatMessage } from './chat'

export const PATCH = 'org.tangled.review.patch'

export type Proposal = {
  ticket: string
  title: string
  targetBranch: string
  base: string
  head: string
  sourceRepo: string
  patchKeys: string[]
  author: string
}

type Listed = { uri: string; cid?: string; value: Record<string, unknown> }

const MAX_PAGES = 10
const HISTORY_READ = 100

async function listAll(knot: string, repo: string, collection: string, fetcher: Fetcher): Promise<Listed[]> {
  const out: Listed[] = []
  let cursor: string | undefined
  for (let page = 0; page < MAX_PAGES; page++) {
    const params = new URLSearchParams({ repo, collection, limit: '100', ...(cursor ? { cursor } : {}) })
    const answer = await fetcher(`${knot}/xrpc/com.atproto.repo.listRecords?${params}`)
    if (!answer.ok) throw new Error(`${new URL(knot).host} answered ${answer.status}.`)
    const body = (await answer.json()) as { records?: Listed[]; cursor?: string }
    out.push(...(body.records ?? []))
    if (!body.cursor || !(body.records ?? []).length) break
    cursor = body.cursor
  }
  return out
}

const text = (v: unknown): string => typeof v === 'string' ? v : v && typeof v === 'object' && typeof (v as { text?: unknown }).text === 'string' ? (v as { text: string }).text : ''
const keyOf = (uri: string) => uri.split('/').pop() ?? ''
const oidOf = (v: unknown): string => { const oid = (v as { oid?: unknown } | null | undefined)?.oid; return typeof oid === 'string' ? oid : '' }

export function proposalsFrom(tickets: Listed[], patches: Listed[]): Omit<Proposal, 'author'>[] {
  const open = new Map(tickets
    .filter((t) => typeof t.value.targetBranch === 'string' && (t.value.state ?? 'open') === 'open')
    .map((t) => [keyOf(t.uri), t]))
  const byTicket = new Map<string, Listed[]>()
  for (const p of patches) {
    const ticket = p.value.ticket
    if (typeof ticket !== 'string' || !open.has(ticket)) continue
    byTicket.set(ticket, [...(byTicket.get(ticket) ?? []), p])
  }
  const out: Omit<Proposal, 'author'>[] = []
  for (const [key, list] of byTicket) {
    const asked = open.get(key)!
    const dated = list.map((p, i) => ({ p, i, at: typeof p.value.createdAt === 'string' ? p.value.createdAt : '' }))
    dated.sort((a, b) => (a.at && b.at ? a.at.localeCompare(b.at) : 0) || a.i - b.i)
    const newest = dated[dated.length - 1].p
    const head = oidOf(newest.value.head)
    const base = oidOf(newest.value.base)
    if (!head) continue
    const source = newest.value.source as { repo?: unknown } | undefined
    if (typeof source?.repo !== 'string') continue
    out.push({
      ticket: asked.uri, title: text(asked.value.title), targetBranch: String(asked.value.targetBranch), base, head,
      sourceRepo: source.repo,
      patchKeys: list.map((p) => keyOf(p.uri)).sort(),
    })
  }
  return out.sort((a, b) => a.ticket.localeCompare(b.ticket))
}

export async function latestEditor(knot: string, uri: string, fetcher: Fetcher): Promise<string | null> {
  const params = new URLSearchParams({ uri, limit: '1', order: 'desc' })
  const answer = await fetcher(`${knot}/xrpc/org.tangled.repo.listRecordVersions?${params}`)
  if (!answer.ok) return null
  const body = (await answer.json()) as { versions?: { editor?: unknown }[] }
  const editor = body.versions?.[0]?.editor
  return typeof editor === 'string' ? editor : null
}

export async function repositoryOwner(repoDid: string, plcDirectory: string, fetcher: Fetcher): Promise<string | null> {
  const knot = await knotOf(repoDid, plcDirectory, fetcher).catch(() => null)
  if (!knot) return null
  const params = new URLSearchParams({ repo: repoDid, collection: MANIFEST, rkey: 'self' })
  const answer = await fetcher(`${knot}/xrpc/com.atproto.repo.getRecord?${params}`).catch(() => null)
  if (!answer?.ok) return null
  const body = (await answer.json()) as { value?: { declaration?: { owner?: unknown } } }
  const owner = body.value?.declaration?.owner
  return typeof owner === 'string' ? owner : null
}

export async function listProposals(knot: string, targetRepo: string, agents: string[], plcDirectory: string, fetcher: Fetcher): Promise<Proposal[]> {
  if (!agents.length) return []
  const [tickets, patches] = await Promise.all([listAll(knot, targetRepo, TICKET, fetcher), listAll(knot, targetRepo, PATCH, fetcher)])
  const allowed = new Set(agents)
  const checked = await Promise.all(proposalsFrom(tickets, patches).map(async (p) => {
    const [editor, owner] = await Promise.all([latestEditor(knot, p.ticket, fetcher), repositoryOwner(p.sourceRepo, plcDirectory, fetcher)])
    return editor && editor === owner && allowed.has(editor) ? { ...p, author: editor } : null
  }))
  return unmerged(knot, targetRepo, checked.filter((p): p is Proposal => p !== null), fetcher)
}

async function unmerged(knot: string, targetRepo: string, proposals: Proposal[], fetcher: Fetcher): Promise<Proposal[]> {
  const branches = [...new Set(proposals.map((p) => p.targetBranch))]
  const histories = new Map(await Promise.all(branches.map(async (branch) => {
    const commits = await listCommits(knot, targetRepo, branch, HISTORY_READ, fetcher)
    return [branch, new Set(commits.map((c) => c.hash))] as const
  })))
  return proposals.filter((p) => !histories.get(p.targetBranch)?.has(p.head))
}

export function unchangedSinceShown(now: Proposal | undefined, shown: Proposal): boolean {
  return !!now && !now.patchKeys.includes('') && now.head === shown.head && now.patchKeys.length === shown.patchKeys.length && now.patchKeys.every((k, i) => k === shown.patchKeys[i])
}

export async function knotOf(repoDid: string, plcDirectory: string, fetcher: Fetcher): Promise<string | null> {
  return knotEndpoint(await resolveDid(repoDid, plcDirectory, fetcher))
}

export async function branchHead(knot: string, repoDid: string, branch: string, fetcher: Fetcher): Promise<string> {
  const params = new URLSearchParams({ repo: repoDid, name: branch })
  const answer = await fetcher(`${knot}/xrpc/org.tangled.git.getBranch?${params}`)
  if (!answer.ok) throw new Error(`${new URL(knot).host} answered ${answer.status}.`)
  const body = (await answer.json()) as { hash?: unknown }
  if (typeof body.hash !== 'string') throw new Error(`${new URL(knot).host} named no version.`)
  return body.hash
}

/** Each agent's latest act, by DID: the title of its open proposal if it has one with a title, otherwise the text of its latest chat message. */
export function latestActs(agents: string[], proposals: Proposal[], messages: ChatMessage[]): Record<string, string> {
  const acts: Record<string, string> = {}
  for (const agent of agents) {
    const titled = proposals.find((p) => p.author === agent && p.title.trim())
    const said = messages.filter((m) => m.from === agent && m.text.trim()).pop()
    const act = titled?.title.trim() ?? said?.text.trim()
    if (act) acts[agent] = act
  }
  return acts
}
