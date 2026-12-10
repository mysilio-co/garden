// A publication's records, read live from its owner's PDS for the publication's site (the site build mode,
// SITE_PUBLICATION). Read-only: the DID is resolved to its PDS, then the publication is read with getRecord
// and its documents with listRecords. Each request carries `next.revalidate`, so Next caches the answers
// and serves them stale while it fetches fresh ones: a new article shows within that time, with no build.
import type { SiteInput } from './site'

export type Fetch = (url: string, init?: RequestInit & { next?: { revalidate?: number } }) => Promise<Response>

export interface SiteSource {
  publication: string // at://<did>/site.standard.publication/<rkey>
  plcDirectory?: string // where did:plc identities are resolved; https://plc.directory by default
  revalidate?: number // seconds; 60 by default
  fetch?: Fetch // stands in for the network in tests
}

export function parsePublication(uri: string): { did: string; rkey: string } {
  const m = /^at:\/\/(did:[a-z0-9]+:[A-Za-z0-9._:%-]+)\/site\.standard\.publication\/([A-Za-z0-9._:~-]+)$/.exec(uri)
  if (!m) throw new Error(`SITE_PUBLICATION must be at://<did>/site.standard.publication/<rkey>, not ${uri}`)
  return { did: m[1], rkey: m[2] }
}

async function json<T>(f: Fetch, url: string, revalidate: number): Promise<T> {
  const res = await f(url, { next: { revalidate } })
  if (!res.ok) throw new Error(`${url.split('?')[0]}: ${res.status}`)
  return (await res.json()) as T
}

/** The PDS that holds a DID's records, from its DID document. */
export async function pdsOf(did: string, src: SiteSource): Promise<string> {
  const f = src.fetch ?? (fetch as Fetch)
  const r = src.revalidate ?? 60
  const doc = did.startsWith('did:web:')
    ? await json<{ service?: { id: string; type: string; serviceEndpoint: string }[] }>(f, `https://${did.slice(8).replace(/:/g, '/')}/.well-known/did.json`, r)
    : await json<{ service?: { id: string; type: string; serviceEndpoint: string }[] }>(f, `${(src.plcDirectory ?? 'https://plc.directory').replace(/\/+$/, '')}/${did}`, r)
  const pds = doc.service?.find((s) => s.id.endsWith('#atproto_pds') || s.type === 'AtprotoPersonalDataServer')?.serviceEndpoint
  if (!pds) throw new Error(`${did} names no PDS`)
  return pds.replace(/\/+$/, '')
}

/** The publication and every document in its owner's repo, as buildSite takes them. */
export async function loadSite(src: SiteSource): Promise<SiteInput> {
  const f = src.fetch ?? (fetch as Fetch)
  const r = src.revalidate ?? 60
  const { did, rkey } = parsePublication(src.publication)
  const pds = await pdsOf(did, src)
  const pub = await json<{ uri: string; value: Record<string, unknown> }>(f,
    `${pds}/xrpc/com.atproto.repo.getRecord?${new URLSearchParams({ repo: did, collection: 'site.standard.publication', rkey })}`, r)
  const documents: SiteInput['documents'] = []
  let cursor: string | undefined
  do {
    const page = await json<{ cursor?: string; records: { uri: string; value: Record<string, unknown> }[] }>(f,
      `${pds}/xrpc/com.atproto.repo.listRecords?${new URLSearchParams({ repo: did, collection: 'site.standard.document', limit: '100', ...(cursor ? { cursor } : {}) })}`, r)
    documents.push(...page.records.map((x) => ({ uri: x.uri, value: x.value })))
    cursor = page.cursor
  } while (cursor)
  return { publication: { uri: pub.uri, value: pub.value }, documents }
}

/** Which of buildSite's files a request path asks for, or null for none. */
export function fileFor(path: string): string {
  const clean = path.replace(/^\/+|\/+$/g, '')
  if (clean === '') return 'index.html'
  if (clean === '.well-known/site.standard.publication') return clean
  return `${clean}/index.html`
}
