import type { OAuthSession } from './oauth'

type ProfileSession = Pick<OAuthSession, 'did' | 'fetchHandler'>

export async function readAvatar(session: ProfileSession): Promise<Blob | null> {
  try {
    const record = await session.fetchHandler(`/xrpc/com.atproto.repo.getRecord?${new URLSearchParams({ repo: session.did, collection: 'app.bsky.actor.profile', rkey: 'self' })}`, { method: 'GET' })
    if (!record.ok) return null
    const avatar = ((await record.json()) as { value?: { avatar?: { ref?: { $link?: unknown }; mimeType?: unknown } } }).value?.avatar
    const cid = avatar?.ref?.$link
    if (typeof cid !== 'string') return null
    const image = await session.fetchHandler(`/xrpc/com.atproto.sync.getBlob?${new URLSearchParams({ did: session.did, cid })}`, { method: 'GET' })
    if (!image.ok) return null
    return new Blob([await image.arrayBuffer()], { type: typeof avatar?.mimeType === 'string' ? avatar.mimeType : 'image/jpeg' })
  } catch {
    return null
  }
}
