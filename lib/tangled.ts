export const DECLARATION = 'org.tangled.repo.declaration'
export const MANIFEST = 'org.tangled.repo.manifest'
export const TICKET = 'org.tangled.track.ticket'

export type Fetcher = (url: string) => Promise<Response>
export type PdsFetcher = (path: string) => Promise<Response>

const BUSY = [429, 503]
const WAITS_MS = [1000, 2000, 4000, 8000]
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

/**
 * Asks again, up to four times over 15 seconds, while a server answers that it is busy, and not after `signal` is aborted.
 * A Tangled knot answers so before it does the work, so a write can be asked again too; but it may have used up the
 * token, so a write whose token works only once needs a new one for each ask.
 */
export async function untilNotBusy(ask: () => Promise<Response>, wait: (ms: number) => Promise<void> = pause, signal?: AbortSignal): Promise<Response> {
  let answer = await ask()
  for (const ms of WAITS_MS) {
    if (!BUSY.includes(answer.status) || signal?.aborted) break
    await wait(ms)
    if (signal?.aborted) break
    answer = await ask()
  }
  return answer
}

export type Declaration = { name: string; repoDid: string }
export type Signature = { name: string; email: string; when: string }
export type Commit = { hash: string; message: string; author: Signature; committer?: Signature }
export type TreeEntry = { name: string; isFolder: boolean; size: number; lastCommit?: Commit }
export type Branches = { names: string[]; defaultBranch: string | null; total: number }
export type Issue = { number: string; title: string; body: string; state: string; createdAt: string; uri: string }
export type Repository = Declaration & {
  owner: string
  knot: string | null
  description: string
  confirmed: boolean
  problem?: string
}
export type FileContent =
  | { kind: 'text'; text: string; truncated: boolean }
  | { kind: 'image'; blob: Blob }
  | { kind: 'binary'; size: number }

export class TangledError extends Error {
  readonly status?: number
  readonly code?: string
  constructor(message: string, status?: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const FOLDER_MODE = '0040000'
const SHOWN_TEXT_LIMIT = 200_000
const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', ico: 'image/x-icon',
}

type DidDocument = { alsoKnownAs?: unknown; service?: { id?: string; type?: string; serviceEndpoint?: unknown }[] }

export function serviceEndpoint(doc: DidDocument, fragment: string): string | null {
  const found = (doc.service ?? []).find((s) => typeof s.id === 'string' && (s.id === `#${fragment}` || s.id.endsWith(`#${fragment}`)))
  return typeof found?.serviceEndpoint === 'string' ? found.serviceEndpoint.replace(/\/+$/, '') : null
}

/** The origin of the knot a repository's identity names, without the path its endpoint may carry. */
export function knotEndpoint(doc: DidDocument): string | null {
  const endpoint = serviceEndpoint(doc, 'tangled_knot')
  if (!endpoint) return null
  try {
    const url = new URL(endpoint)
    return url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) ? url.origin : null
  } catch {
    return null
  }
}

export function didDocumentUrl(did: string, plcDirectory: string): string {
  if (did.startsWith('did:plc:')) return `${plcDirectory.replace(/\/+$/, '')}/${did}`
  if (did.startsWith('did:web:')) return `https://${decodeURIComponent(did.slice('did:web:'.length))}/.well-known/did.json`
  throw new TangledError(`Garden can't read the identity ${did}.`)
}

async function readJson<T>(answer: Response, what: string): Promise<T> {
  if (!answer.ok) {
    let code: string | undefined
    try { code = ((await answer.json()) as { error?: string }).error } catch {}
    throw new TangledError(`${what} answered ${answer.status}${code ? ` (${code})` : ''}.`, answer.status, code)
  }
  return (await answer.json()) as T
}

async function reach(fetcher: Fetcher, url: string, where: string): Promise<Response> {
  try {
    return await fetcher(url)
  } catch {
    throw new TangledError(`No answer from ${where}.`)
  }
}

const hostOf = (url: string) => { try { return new URL(url).host } catch { return url } }

export async function resolveDid(did: string, plcDirectory: string, fetcher: Fetcher): Promise<DidDocument> {
  const url = didDocumentUrl(did, plcDirectory)
  return readJson<DidDocument>(await reach(fetcher, url, hostOf(url)), `The identity directory for ${did}`)
}

/** The handle a DID document names, kept only when the handle resolver answers that it belongs to the same DID; otherwise null. */
export async function verifiedHandle(did: string, plcDirectory: string, resolver: string, fetcher: Fetcher): Promise<string | null> {
  const doc = await resolveDid(did, plcDirectory, fetcher).catch(() => null)
  const names = Array.isArray(doc?.alsoKnownAs) ? doc.alsoKnownAs : []
  const claimed = names.find((n): n is string => typeof n === 'string' && n.startsWith('at://'))?.slice('at://'.length)
  if (!claimed) return null
  const answer = await fetcher(`${resolver.replace(/\/+$/, '')}/xrpc/com.atproto.identity.resolveHandle?${new URLSearchParams({ handle: claimed })}`).catch(() => null)
  const body = answer?.ok ? ((await answer.json().catch(() => null)) as { did?: unknown } | null) : null
  return body?.did === did ? claimed : null
}

export async function listDeclarations(pds: PdsFetcher, owner: string): Promise<Declaration[]> {
  const found: Declaration[] = []
  let cursor: string | undefined
  for (let page = 0; page < 20; page++) {
    const query = new URLSearchParams({ repo: owner, collection: DECLARATION, limit: '100', ...(cursor ? { cursor } : {}) })
    let answer: Response
    try { answer = await pds(`/xrpc/com.atproto.repo.listRecords?${query}`) } catch { throw new TangledError('No answer from your server.') }
    const body = await readJson<{ records?: { uri?: string; value?: { repo?: unknown } }[]; cursor?: string }>(answer, 'Your server')
    for (const r of body.records ?? []) {
      const name = typeof r.uri === 'string' ? r.uri.split('/').pop() : undefined
      if (name && typeof r.value?.repo === 'string' && r.value.repo.startsWith('did:')) found.push({ name, repoDid: r.value.repo })
    }
    if (!body.cursor || !body.records?.length) break
    cursor = body.cursor
  }
  return found.sort((a, b) => a.name.localeCompare(b.name))
}

export async function readDeclaration(pds: PdsFetcher, owner: string, name: string): Promise<Declaration | null> {
  let answer: Response
  try {
    answer = await pds(`/xrpc/com.atproto.repo.getRecord?${new URLSearchParams({ repo: owner, collection: DECLARATION, rkey: name })}`)
  } catch {
    throw new TangledError("No answer from the owner's server.")
  }
  if (answer.status === 400 || answer.status === 404) return null
  const body = await readJson<{ value?: { repo?: unknown } }>(answer, "The owner's server")
  return typeof body.value?.repo === 'string' && body.value.repo.startsWith('did:') ? { name, repoDid: body.value.repo } : null
}

export async function publicPds(owner: string, plcDirectory: string, fetcher: Fetcher): Promise<PdsFetcher> {
  const pds = serviceEndpoint(await resolveDid(owner, plcDirectory, fetcher), 'atproto_pds')
  if (!pds) throw new TangledError(`The identity ${owner} names no server.`)
  return (path) => fetcher(`${pds}${path}`)
}

const xrpc = (knot: string, method: string, params: Record<string, string>) => `${knot}/xrpc/${method}?${new URLSearchParams(params)}`

export async function openRepository(owner: string, declaration: Declaration, plcDirectory: string, fetcher: Fetcher): Promise<Repository> {
  const base = { ...declaration, owner, knot: null, description: '', confirmed: false }
  let knot: string | null
  try {
    knot = knotEndpoint(await resolveDid(declaration.repoDid, plcDirectory, fetcher))
  } catch (e) {
    return { ...base, problem: e instanceof Error ? e.message : String(e) }
  }
  if (!knot) return { ...base, problem: "The repository's identity names no knot." }
  try {
    const url = xrpc(knot, 'com.atproto.repo.getRecord', { repo: declaration.repoDid, collection: MANIFEST, rkey: 'self' })
    const manifest = await readJson<{ value?: { description?: unknown; declaration?: { owner?: unknown; name?: unknown } } }>(await reach(fetcher, url, hostOf(knot)), `The knot at ${hostOf(knot)}`)
    const claim = manifest.value?.declaration
    const confirmed = claim?.owner === owner && claim?.name === declaration.name
    return {
      ...base, knot, confirmed,
      description: typeof manifest.value?.description === 'string' ? manifest.value.description : '',
      ...(confirmed ? {} : { problem: "Not confirmed by its knot." }),
    }
  } catch (e) {
    return { ...base, knot, problem: e instanceof Error ? e.message : String(e) }
  }
}

function signature(v: unknown): Signature {
  const s = (v ?? {}) as Partial<Signature>
  return { name: typeof s.name === 'string' ? s.name : '', email: typeof s.email === 'string' ? s.email : '', when: typeof s.when === 'string' ? s.when : '' }
}

function commit(v: unknown): Commit | undefined {
  const c = v as { hash?: unknown; oid?: unknown; message?: unknown; author?: unknown; committer?: unknown } | undefined
  const hash = typeof c?.hash === 'string' ? c.hash : typeof c?.oid === 'string' ? c.oid : null
  if (!c || !hash) return undefined
  return { hash, message: typeof c.message === 'string' ? c.message : '', author: signature(c.author), ...(c.committer ? { committer: signature(c.committer) } : {}) }
}

export const firstLine = (message: string) => message.split('\n', 1)[0]

export async function listBranches(knot: string, repoDid: string, fetcher: Fetcher): Promise<Branches> {
  const body = await readJson<{ branches?: { name?: unknown }[]; defaultBranch?: unknown; total?: unknown }>(
    await reach(fetcher, xrpc(knot, 'org.tangled.git.listBranches', { repo: repoDid, limit: '100' }), hostOf(knot)), `The knot at ${hostOf(knot)}`)
  const names = (body.branches ?? []).map((b) => b.name).filter((n): n is string => typeof n === 'string')
  const defaultBranch = typeof body.defaultBranch === 'string' ? body.defaultBranch : null
  const ordered = defaultBranch && names.includes(defaultBranch) ? [defaultBranch, ...names.filter((n) => n !== defaultBranch)] : names
  return { names: ordered, defaultBranch, total: typeof body.total === 'number' ? body.total : names.length }
}

export async function getTree(knot: string, repoDid: string, ref: string, path: string, fetcher: Fetcher): Promise<{ entries: TreeEntry[]; lastCommit?: Commit }> {
  const body = await readJson<{ entries?: { name?: unknown; mode?: unknown; size?: unknown; lastCommit?: unknown }[]; lastCommit?: unknown }>(
    await reach(fetcher, xrpc(knot, 'org.tangled.git.getTree', { repo: repoDid, ref, path }), hostOf(knot)), `The knot at ${hostOf(knot)}`)
  const entries = (body.entries ?? [])
    .filter((e): e is typeof e & { name: string } => typeof e.name === 'string')
    .map((e) => ({ name: e.name, isFolder: e.mode === FOLDER_MODE, size: typeof e.size === 'number' ? e.size : 0, lastCommit: commit(e.lastCommit) }))
    .sort((a, b) => (a.isFolder === b.isFolder ? a.name.localeCompare(b.name) : a.isFolder ? -1 : 1))
  return { entries, lastCommit: commit(body.lastCommit) }
}

export async function listCommits(knot: string, repoDid: string, ref: string, limit: number, fetcher: Fetcher): Promise<Commit[]> {
  const body = await readJson<{ commits?: unknown[] }>(
    await reach(fetcher, xrpc(knot, 'org.tangled.git.listCommits', { repo: repoDid, ref, limit: String(limit) }), hostOf(knot)), `The knot at ${hostOf(knot)}`)
  return (body.commits ?? []).map(commit).filter((c): c is Commit => !!c)
}

export function imageTypeOf(path: string): string | null {
  const ext = path.split('.').pop()?.toLowerCase() ?? ''
  return IMAGE_TYPES[ext] ?? null
}

export function asText(bytes: Uint8Array): { text: string; truncated: boolean } | null {
  if (bytes.subarray(0, 8000).includes(0)) return null
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return text.length > SHOWN_TEXT_LIMIT ? { text: text.slice(0, SHOWN_TEXT_LIMIT), truncated: true } : { text, truncated: false }
  } catch {
    return null
  }
}

export async function getFile(knot: string, repoDid: string, ref: string, path: string, fetcher: Fetcher): Promise<FileContent> {
  const answer = await reach(fetcher, xrpc(knot, 'org.tangled.git.getBlob', { repo: repoDid, ref, path }), hostOf(knot))
  if (!answer.ok) await readJson(answer, `The knot at ${hostOf(knot)}`)
  const bytes = new Uint8Array(await answer.arrayBuffer())
  const image = imageTypeOf(path)
  if (image) return { kind: 'image', blob: new Blob([bytes], { type: image }) }
  const text = asText(bytes)
  return text ? { kind: 'text', ...text } : { kind: 'binary', size: bytes.length }
}

const markupText = (v: unknown): string =>
  typeof v === 'string' ? v : typeof (v as { text?: unknown } | undefined)?.text === 'string' ? (v as { text: string }).text : ''

export function issueFrom(record: { uri?: unknown; value?: Record<string, unknown> }): Issue | null {
  const v = record.value
  if (typeof record.uri !== 'string' || !v || v.$type !== TICKET || v.targetBranch) return null
  return {
    number: record.uri.split('/').pop() ?? '',
    title: markupText(v.title),
    body: markupText(v.body),
    state: typeof v.state === 'string' ? v.state : 'open',
    createdAt: typeof v.createdAt === 'string' ? v.createdAt : '',
    uri: record.uri,
  }
}

export async function listIssues(knot: string, repoDid: string, cursor: string | undefined, fetcher: Fetcher): Promise<{ issues: Issue[]; cursor?: string }> {
  const params: Record<string, string> = { repo: repoDid, collection: TICKET, limit: '100', ...(cursor ? { cursor } : {}) }
  const body = await readJson<{ records?: { uri?: unknown; value?: Record<string, unknown> }[]; cursor?: string }>(
    await reach(fetcher, xrpc(knot, 'com.atproto.repo.listRecords', params), hostOf(knot)), `The knot at ${hostOf(knot)}`)
  const issues = (body.records ?? []).map(issueFrom).filter((i): i is Issue => !!i)
  return { issues, cursor: body.records?.length && body.cursor ? body.cursor : undefined }
}

export async function listAllIssues(knot: string, repoDid: string, fetcher: Fetcher, maxPages = 10): Promise<{ issues: Issue[]; complete: boolean }> {
  const issues: Issue[] = []
  let cursor: string | undefined
  for (let page = 0; page < maxPages; page++) {
    const next = await listIssues(knot, repoDid, cursor, fetcher)
    issues.push(...next.issues)
    if (!next.cursor) return { issues: sortIssues(issues), complete: true }
    cursor = next.cursor
  }
  return { issues: sortIssues(issues), complete: false }
}

export async function getIssue(knot: string, repoDid: string, number: string, fetcher: Fetcher): Promise<Issue | null> {
  const answer = await reach(fetcher, xrpc(knot, 'com.atproto.repo.getRecord', { repo: repoDid, collection: TICKET, rkey: number }), hostOf(knot))
  if (answer.status === 400 || answer.status === 404) return null
  return issueFrom(await readJson<{ uri?: unknown; value?: Record<string, unknown> }>(answer, `The knot at ${hostOf(knot)}`))
}

export const sortIssues = (issues: Issue[]) =>
  [...issues].sort((a, b) => (a.state === 'open') === (b.state === 'open') ? b.createdAt.localeCompare(a.createdAt) : a.state === 'open' ? -1 : 1)
