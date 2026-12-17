import { DECLARATION } from './tangled'
import { HOSTED_KNOT_AUDIENCE } from './scopes'

export type Poster = (url: string, init: RequestInit) => Promise<Response>
const postPublicly: Poster = (url, init) => fetch(url, { ...init, credentials: 'omit', referrerPolicy: 'no-referrer' })

export const HOSTED_KNOT = 'https://knot1.tangled.sh'
export const HOSTED_SPINDLE = 'https://spindle.tangled.network'
/** The repository a site's new repository is cloned from, so it starts with a commit and a branch a proposal can target; null until it exists. */
export const SITE_STARTER: string | null = null
export const DEFAULT_BRANCH = 'main'

const REPO_TOKEN_SECONDS = 55
const DESCRIPTION_LIMIT = 140

export type Signer = {
  did: string
  fetchHandler: (path: string, init: RequestInit) => Promise<Response>
}

export class RepositoryError extends Error {
  readonly code?: string
  constructor(message: string, code?: string) {
    super(message)
    this.code = code
  }
}

export const serviceDidForHost = (url: string) => `did:web:${new URL(url).host.replace(/:/g, '%3A')}`

export function repositoryNameProblem(name: string): string | null {
  if (!name) return 'A name is needed.'
  if (name.length > 100) return 'At most 100 characters.'
  if (!/^[a-zA-Z0-9._-]+$/.test(name)) return 'Letters, numbers, periods, hyphens and underscores only.'
  if (name.endsWith('.') || name.includes('..')) return 'No period at the end, and no two in a row.'
  if (['.git', 'self'].includes(name.toLowerCase()) || /\.git$/i.test(name)) return 'That name is reserved.'
  return null
}

async function answer<T>(response: Response, what: string): Promise<T> {
  const text = await response.text()
  let body: Record<string, unknown> = {}
  try { body = text ? JSON.parse(text) : {} } catch {}
  if (!response.ok) throw new RepositoryError(`${what}: ${String(body.message ?? body.error ?? response.status)}`, typeof body.error === 'string' ? body.error : undefined)
  return body as T
}

export async function serviceToken(signer: Signer, aud: string, lxm: string): Promise<string> {
  const params = new URLSearchParams({ aud, lxm, exp: String(Math.floor(Date.now() / 1000) + 60) })
  const { token } = await answer<{ token?: string }>(await signer.fetchHandler(`/xrpc/com.atproto.server.getServiceAuth?${params}`, { method: 'GET' }), 'Your server')
  if (!token) throw new RepositoryError('Your server gave no token.')
  return token
}

async function call<T>(post: Poster, base: string, method: string, token: string, input: unknown): Promise<T> {
  let response: Response
  try {
    response = await post(`${base}/xrpc/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(input),
    })
  } catch {
    throw new RepositoryError(`No answer from ${new URL(base).host}.`)
  }
  return answer<T>(response, new URL(base).host)
}

export async function createRepository(signer: Signer, input: { name: string; description?: string; source?: string | null }, post: Poster = postPublicly,
  knot = HOSTED_KNOT, spindle = HOSTED_SPINDLE, knotAudience = HOSTED_KNOT_AUDIENCE): Promise<{ name: string; repoDid: string }> {
  const name = input.name.trim()
  const problem = repositoryNameProblem(name)
  if (problem) throw new RepositoryError(problem)
  const description = input.description?.trim() || undefined
  if (description && [...description].length > DESCRIPTION_LIMIT) throw new RepositoryError(`At most ${DESCRIPTION_LIMIT} characters of description.`)
  const createdAt = new Date().toISOString()
  const made = await call<{ did?: string }>(post, knot, 'org.tangled.repo.createRepo', await serviceToken(signer, knotAudience, 'org.tangled.repo.createRepo'), {
    name, createdAt, spindle: serviceDidForHost(spindle), defaultBranch: DEFAULT_BRANCH, ...(description ? { description } : {}),
    ...(input.source ? { source: { $type: 'org.tangled.repo.defs#sourceTangled', did: input.source } } : {}),
  })
  if (!made.did) throw new RepositoryError(`${new URL(knot).host} made no repository.`)
  try {
    await answer(await signer.fetchHandler('/xrpc/com.atproto.repo.createRecord', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ repo: signer.did, collection: DECLARATION, rkey: name.toLowerCase(), record: { $type: DECLARATION, repo: made.did, createdAt } }),
    }), 'Your server')
  } catch (e) {
    throw new RepositoryError(`${name} is on ${new URL(knot).host} but not declared in your account: ${e instanceof Error ? e.message : String(e)}`)
  }
  return { name, repoDid: made.did }
}

export async function addDeploySecret(signer: Signer, target: { knot: string; repoDid: string }, key: string, value: string,
  post: Poster = postPublicly, spindle = HOSTED_SPINDLE): Promise<void> {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) throw new RepositoryError('Letters, numbers and underscores, not starting with a number.')
  if (!value) throw new RepositoryError('A value is needed.')
  const lxm = 'org.tangled.secret.addSecret'
  const { token } = await call<{ token?: string }>(post, target.knot, 'org.tangled.repo.mintToken', await serviceToken(signer, target.repoDid, 'org.tangled.repo.mintToken'), {
    repo: target.repoDid, aud: serviceDidForHost(spindle), lxm, exp: Math.floor(Date.now() / 1000) + REPO_TOKEN_SECONDS,
  })
  if (!token) throw new RepositoryError(`${new URL(target.knot).host} gave no token.`)
  await call(post, spindle, lxm, token, { repo: target.repoDid, key, value })
}

export const TANGLED_API = 'https://api.tangled.org'
const MERGE = 'org.tangled.temp.git.mergeCommit'

export type Merge = { targetRepo: string; targetBranch: string; targetCommit: string; sourceRepo: string; sourceCommit: string; message: string }

export async function mergeChange(signer: Signer, merge: Merge, post: Poster = postPublicly, api = TANGLED_API, knotAudience = HOSTED_KNOT_AUDIENCE): Promise<void> {
  const token = await serviceToken(signer, knotAudience, 'org.tangled.git.receivePack')
  await call(post, api, MERGE, token, {
    target: { $type: `${MERGE}#target`, repo: merge.targetRepo, branch: merge.targetBranch, commit: merge.targetCommit },
    source: { $type: `${MERGE}#source`, repo: merge.sourceRepo, commit: merge.sourceCommit },
    style: { $type: `${MERGE}#mergeStyleMerge`, commit: { message: merge.message } },
  })
}
