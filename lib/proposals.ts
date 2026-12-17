import { TICKET, resolveDid, serviceEndpoint, type Fetcher } from './tangled'

export const PATCH = 'org.tangled.review.patch'

export type Proposal = {
  ticket: string
  title: string
  base: string
  head: string
  sourceRepo: string
  patchKeys: string[]
}

type Listed = { uri: string; cid?: string; value: Record<string, unknown> }

const MAX_PAGES = 10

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
const uriOf = (v: unknown): string => typeof v === 'string' ? v : v && typeof v === 'object' && typeof (v as { uri?: unknown }).uri === 'string' ? (v as { uri: string }).uri : ''
const keyOf = (uri: string) => uri.split('/').pop() ?? ''

export function proposalsFrom(tickets: Listed[], patches: Listed[], targetRepo: string): Proposal[] {
  const open = new Map(tickets
    .filter((t) => typeof t.value.targetBranch === 'string' && (t.value.state ?? 'open') === 'open')
    .map((t) => [t.uri, t]))
  const byTicket = new Map<string, Listed[]>()
  for (const p of patches) {
    const ticket = uriOf(p.value.ticket)
    if (!open.has(ticket)) continue
    byTicket.set(ticket, [...(byTicket.get(ticket) ?? []), p])
  }
  const out: Proposal[] = []
  for (const [ticket, list] of byTicket) {
    const dated = list.map((p, i) => ({ p, i, at: typeof p.value.createdAt === 'string' ? p.value.createdAt : '' }))
    dated.sort((a, b) => (a.at && b.at ? a.at.localeCompare(b.at) : 0) || a.i - b.i)
    const newest = dated[dated.length - 1].p
    const head = typeof newest.value.head === 'string' ? newest.value.head : ''
    const base = typeof newest.value.base === 'string' ? newest.value.base : ''
    if (!head) continue
    const source = newest.value.source as { repo?: unknown } | undefined
    out.push({
      ticket, title: text(open.get(ticket)?.value.title), base, head,
      sourceRepo: typeof source?.repo === 'string' ? source.repo : targetRepo,
      patchKeys: list.map((p) => keyOf(p.uri)).sort(),
    })
  }
  return out.sort((a, b) => a.ticket.localeCompare(b.ticket))
}

export async function listProposals(knot: string, targetRepo: string, fetcher: Fetcher): Promise<Proposal[]> {
  const [tickets, patches] = await Promise.all([listAll(knot, targetRepo, TICKET, fetcher), listAll(knot, targetRepo, PATCH, fetcher)])
  return proposalsFrom(tickets, patches, targetRepo)
}

export function unchangedSinceShown(now: Proposal | undefined, shown: Proposal): boolean {
  return !!now && !now.patchKeys.includes('') && now.head === shown.head && now.patchKeys.length === shown.patchKeys.length && now.patchKeys.every((k, i) => k === shown.patchKeys[i])
}

export async function knotOf(repoDid: string, plcDirectory: string, fetcher: Fetcher): Promise<string | null> {
  return serviceEndpoint(await resolveDid(repoDid, plcDirectory, fetcher), 'tangled_knot')
}
