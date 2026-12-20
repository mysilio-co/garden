import type { OAuthSession } from './oauth'
import { SPACE_TYPE } from './scopes'
import { resolveDid, serviceEndpoint } from './tangled'

export type HttpFetch = (url: string, init?: RequestInit) => Promise<Response>
const fetchPublicly: HttpFetch = (url, init) => fetch(url, { ...init, credentials: 'omit', referrerPolicy: 'no-referrer' })

export const CHAT_COLLECTION = 'place.stream.chat.message'
export const CHAT_KEY = 'chat'
const MAX_PAGES = 20

export const chatSpaceRef = (owner: string) => `at:space/${owner}/${SPACE_TYPE}/${CHAT_KEY}`

export type ChatEntry = { uri: string; cid: string | null; repo: string; value: Record<string, unknown> }

export type ChatMessage = { uri: string; cid: string | null; from: string; text: string; at: string; parent: string | null }

export type ChatTransport = {
  owner: string
  ensureSpace: () => Promise<void>
  members: () => Promise<string[]>
  putMembers: (dids: string[]) => Promise<void>
  removeMembers: (dids: string[]) => Promise<void>
  list: (repo: string) => Promise<ChatEntry[]>
  send: (record: Record<string, unknown>) => Promise<{ uri: string; cid: string | null }>
}

export class ChatError extends Error {
  readonly code?: string
  constructor(message: string, code?: string) { super(message); this.code = code }
}

async function answer<T>(response: Response): Promise<T> {
  const text = await response.text()
  let body: Record<string, unknown> = {}
  try { body = text ? JSON.parse(text) : {} } catch {}
  if (!response.ok) throw new ChatError(String(body.message ?? body.error ?? response.status), typeof body.error === 'string' ? body.error : undefined)
  return body as T
}

export function messageFrom(entry: ChatEntry): ChatMessage | null {
  const v = entry.value
  if (typeof v.text !== 'string' || typeof v.createdAt !== 'string') return null
  const reply = v.reply as { parent?: { uri?: unknown } } | undefined
  return { uri: entry.uri, cid: entry.cid, from: entry.repo, text: v.text, at: v.createdAt, parent: typeof reply?.parent?.uri === 'string' ? reply.parent.uri : null }
}

export function chatRecord(text: string, streamer: string, now = new Date()): Record<string, unknown> {
  return { $type: CHAT_COLLECTION, text, createdAt: now.toISOString(), streamer }
}

export async function readChat(transport: ChatTransport, members: string[]): Promise<ChatMessage[]> {
  const repos = [transport.owner, ...members.filter((m) => m !== transport.owner)]
  const lists = await Promise.all(repos.map((r) => transport.list(r).catch(() => [] as ChatEntry[])))
  return lists.flat().filter((e) => repos.includes(e.repo)).map(messageFrom).filter((m): m is ChatMessage => m !== null)
    .sort((a, b) => a.at.localeCompare(b.at) || a.uri.localeCompare(b.uri))
}

function entriesFrom(records: unknown, space: string, repo: string): ChatEntry[] {
  const out: ChatEntry[] = []
  for (const r of Array.isArray(records) ? records : []) {
    const rec = r as { collection?: unknown; rkey?: unknown; cid?: unknown; value?: unknown }
    if (rec.collection !== CHAT_COLLECTION || typeof rec.rkey !== 'string' || !/^[A-Za-z0-9._:~-]{1,512}$/.test(rec.rkey)) continue
    if (!rec.value || typeof rec.value !== 'object' || Array.isArray(rec.value)) continue
    out.push({ uri: `${space}/${repo}/${CHAT_COLLECTION}/${rec.rkey}`, cid: typeof rec.cid === 'string' ? rec.cid : null, repo, value: rec.value as Record<string, unknown> })
  }
  return out
}

export type MemberReader = (space: string, repo: string) => Promise<ChatEntry[]>

export function credentialReader(session: OAuthSession, plcDirectory: string, fetcher: HttpFetch = fetchPublicly): MemberReader {
  return async (space, repo) => {
    const [{ P256Keypair }, { createSpaceSigHeaders }] = await Promise.all([import('@atproto/crypto'), import('@atproto/space')])
    const pdsOfMember = serviceEndpoint(await resolveDid(repo, plcDirectory, (url) => fetcher(url)), 'atproto_pds')
    if (!pdsOfMember) throw new ChatError(`${repo} names no server.`)
    const host = String((await session.getTokenInfo(false)).aud)
    const issued = await answer<{ token?: string }>(await session.fetchHandler(`/xrpc/com.atproto.space.getDelegationToken?${new URLSearchParams({ space })}`, { method: 'GET' }))
    if (!issued.token) throw new ChatError('No delegation token.')
    const key = await P256Keypair.create({ exportable: false })
    const authorized = await answer<{ credential?: string }>(await fetcher(`${host.replace(/\/$/, '')}/xrpc/com.atproto.space.authorizeSpaceSync`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ space, credentialKey: key.did(), delegationToken: issued.token }),
    }))
    if (!authorized.credential) throw new ChatError('No credential.')
    const out: ChatEntry[] = []
    let cursor: string | undefined
    for (let page = 0; page < MAX_PAGES; page++) {
      const { headers } = await createSpaceSigHeaders({ authorization: `Atproto-Space-Credential ${authorized.credential}`, audience: repo as `did:${string}:${string}`, keypair: key })
      const params = new URLSearchParams({ space, repo, collection: CHAT_COLLECTION, limit: '100', ...(cursor ? { cursor } : {}) })
      const listed = await answer<{ records?: unknown; cursor?: string }>(await fetcher(`${pdsOfMember.replace(/\/$/, '')}/xrpc/com.atproto.space.listRecords?${params}`, { headers }))
      out.push(...entriesFrom(listed.records, space, repo))
      if (!listed.cursor || !Array.isArray(listed.records) || !listed.records.length) break
      cursor = listed.cursor
    }
    return out
  }
}

export function sessionTransport(session: OAuthSession, readMember: MemberReader): ChatTransport {
  const owner = session.did
  const space = chatSpaceRef(owner)
  const get = async <T>(method: string, params: Record<string, string>) => answer<T>(await session.fetchHandler(`/xrpc/${method}?${new URLSearchParams(params)}`, { method: 'GET' }))
  const post = async <T>(method: string, body: unknown) => answer<T>(await session.fetchHandler(`/xrpc/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))
  return {
    owner,
    async ensureSpace() {
      try { await get('com.atproto.space.getSpace', { space }); return } catch (e) {
        if (!(e instanceof ChatError) || e.code === 'ScopeMissingError') throw e
      }
      try {
        await post('com.atproto.space.createSpace', { spaceType: SPACE_TYPE, skey: CHAT_KEY, policy: { $type: 'com.atproto.memberspace.policy' } })
      } catch (e) {
        if (!(e instanceof ChatError && e.code === 'SpaceAlreadyExists')) throw e
      }
    },
    async members() {
      const out: string[] = []
      let cursor: string | undefined
      for (let page = 0; page < MAX_PAGES; page++) {
        let listed: { members?: { did?: unknown }[]; cursor?: string }
        try { listed = await get('com.atproto.memberspace.listMembers', { space, limit: '100', ...(cursor ? { cursor } : {}) }) } catch (e) {
          if (e instanceof ChatError && (e.code === 'SpaceNotFound' || e.code === 'InvalidRequest')) return out
          throw e
        }
        out.push(...(listed.members ?? []).map((m) => m.did).filter((d): d is string => typeof d === 'string' && d !== owner))
        if (!listed.cursor || !(listed.members ?? []).length) break
        cursor = listed.cursor
      }
      return out
    },
    async putMembers(dids) { await post('com.atproto.memberspace.putMembers', { space, members: dids.map((did) => ({ did, read: true, write: true })) }) },
    async removeMembers(dids) { await post('com.atproto.memberspace.removeMembers', { space, dids }) },
    async list(repo) {
      if (repo !== owner) return readMember(space, repo)
      const out: ChatEntry[] = []
      let cursor: string | undefined
      for (let page = 0; page < MAX_PAGES; page++) {
        let listed: { records?: unknown; cursor?: string }
        try { listed = await get('com.atproto.space.listRecords', { space, repo, collection: CHAT_COLLECTION, limit: '100', ...(cursor ? { cursor } : {}) }) } catch (e) {
          if (e instanceof ChatError && e.code === 'SpaceNotFound') return out
          throw e
        }
        out.push(...entriesFrom(listed.records, space, repo))
        if (!listed.cursor || !Array.isArray(listed.records) || !listed.records.length) break
        cursor = listed.cursor
      }
      return out
    },
    async send(record) {
      const made = await post<{ uri?: string; cid?: string }>('com.atproto.space.createRecord', { space, repo: owner, collection: CHAT_COLLECTION, record })
      return { uri: made.uri ?? '', cid: made.cid ?? null }
    },
  }
}
