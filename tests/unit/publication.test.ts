// The publishing rule (2026-12-10): a publication is made in the first Publish, by the person's own action, and no
// note is published as a bare document. The build before aee743b offered a web address as a note's site,
// and its Publish grant covered documents only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canPublish, publish } from '@/lib/publish'
import { noteLinking, DID } from './fixtures'

const note = noteLinking('3aaaaaaaaaaaa', 'Lichen', '3aaaaaaaaaaab', 'Symbiosis in lichens')
const BOTH = 'atproto repo:site.standard.publication repo:site.standard.document'

function fakeSession(scope: string) {
  const calls: string[] = []
  return {
    calls,
    session: {
      did: DID,
      async getTokenInfo() { return { scope } },
      async fetchHandler(path: string) { calls.push(path); return new Response('{"uri":"at://x","cid":"y"}', { status: 200 }) },
    } as never,
  }
}

test('a grant for documents only is asked for again', async () => {
  assert.equal(await canPublish(fakeSession('atproto repo:site.standard.document').session), false)
  assert.equal(await canPublish(fakeSession(BOTH).session), true)
})

test('a note is never published as a bare document: a web address as its site is refused, and nothing is sent', async () => {
  const { session, calls } = fakeSession(BOTH)
  await assert.rejects(publish(session, note, 'https://alice.test'), /publication/)
  assert.deepEqual(calls, [])
})
