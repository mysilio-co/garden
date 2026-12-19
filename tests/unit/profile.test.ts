import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readAvatar } from '@/lib/profile'

const DID = 'did:plc:profileprofileprofilepro'
const png = new Uint8Array(new ArrayBuffer(4)); png.set([137, 80, 78, 71])
type Answer = { status: number; body: unknown }
const session = (answers: Record<string, Answer>, seen: string[] = []) => ({
  did: DID,
  async fetchHandler(path: string) {
    seen.push(path)
    const hit = Object.entries(answers).find(([nsid]) => path.includes(nsid))
    if (!hit) return new Response('{}', { status: 404 })
    const [, { status, body }] = hit
    return body instanceof Uint8Array ? new Response(body as Uint8Array<ArrayBuffer>, { status }) : new Response(JSON.stringify(body), { status })
  },
}) as unknown as Parameters<typeof readAvatar>[0]
const profile = { value: { avatar: { $type: 'blob', ref: { $link: 'bafkreiavatar' }, mimeType: 'image/png', size: 4 } } }

test("the avatar comes from the person's own public profile record and its blob", async () => {
  const seen: string[] = []
  const image = await readAvatar(session({ 'repo.getRecord': { status: 200, body: profile }, 'sync.getBlob': { status: 200, body: png } }, seen))
  assert.ok(image)
  assert.equal(image.type, 'image/png')
  assert.deepEqual(new Uint8Array(await image.arrayBuffer()), png)
  assert.ok(seen[0].includes(`repo=${encodeURIComponent(DID)}`) && seen[0].includes('collection=app.bsky.actor.profile') && seen[0].includes('rkey=self'))
  assert.ok(seen[1].includes('cid=bafkreiavatar'))
})

test('no profile record means no avatar', async () => {
  assert.equal(await readAvatar(session({ 'repo.getRecord': { status: 400, body: { error: 'RecordNotFound' } } })), null)
})

test('a profile without an avatar means no avatar', async () => {
  assert.equal(await readAvatar(session({ 'repo.getRecord': { status: 200, body: { value: { displayName: 'Fern' } } } })), null)
})

test('a missing blob or a failed request means no avatar', async () => {
  assert.equal(await readAvatar(session({ 'repo.getRecord': { status: 200, body: profile }, 'sync.getBlob': { status: 400, body: { error: 'BlobNotFound' } } })), null)
  const failing = { did: DID, async fetchHandler() { throw new TypeError('Failed to fetch') } } as unknown as Parameters<typeof readAvatar>[0]
  assert.equal(await readAvatar(failing), null)
})
