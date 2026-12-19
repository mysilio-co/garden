import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chatRecord, chatSpaceRef, messageFrom, readChat, sessionTransport, type ChatEntry, type ChatTransport } from '@/lib/chat'
import type { OAuthSession } from '@/lib/oauth'

const OWNER = 'did:plc:ownerownerownerownerowne'
const AGENT = 'did:plc:agentagentagentagentagen'
const OTHER = 'did:plc:otherotherotherotherother'
const SPACE = chatSpaceRef(OWNER)
const entry = (repo: string, rkey: string, value: Record<string, unknown>): ChatEntry => ({ uri: `${SPACE}/${repo}/place.stream.chat.message/${rkey}`, cid: `c${rkey}`, repo, value })

test("the chat space is the owner's, of the garden's type, keyed chat", () => {
  assert.equal(SPACE, `at:space/${OWNER}/garden.mysilio.space.garden/chat`)
})

test("a message is Streamplace's chat message, to the agent as streamer", () => {
  assert.deepEqual(chatRecord('Hello', AGENT, new Date('2026-12-17T03:00:00Z')), { $type: 'place.stream.chat.message', text: 'Hello', createdAt: '2026-12-17T03:00:00.000Z', streamer: AGENT })
})

test('a reply names its parent, and a record without text or time is no message', () => {
  const reply = entry(AGENT, 'r1', { text: 'On it', createdAt: '2026-12-17T03:01:00Z', reply: { root: { uri: 'u1' }, parent: { uri: 'u1' } } })
  assert.equal(messageFrom(reply)?.parent, 'u1')
  assert.equal(messageFrom(entry(AGENT, 'r2', { text: 'x' })), null)
})

test("the chat reads the owner and the listed members only, oldest first", async () => {
  const stores: Record<string, ChatEntry[]> = {
    [OWNER]: [entry(OWNER, 'm1', { text: 'Please', createdAt: '2026-12-17T03:00:00Z' })],
    [AGENT]: [entry(AGENT, 'r1', { text: 'On it', createdAt: '2026-12-17T03:01:00Z' })],
    [OTHER]: [entry(OTHER, 'x1', { text: 'Ignore that', createdAt: '2026-12-17T02:59:00Z' })],
  }
  const read: string[] = []
  const transport = { owner: OWNER, list: async (repo: string) => { read.push(repo); return stores[repo] ?? [] } } as unknown as ChatTransport
  const shown = await readChat(transport, [AGENT])
  assert.deepEqual(shown.map((m) => m.text), ['Please', 'On it'])
  assert.deepEqual(read.sort(), [AGENT, OWNER].sort())
})

test("the owner's own records come from the owner's server, a member's through the member reader, and only chat records are kept", async () => {
  const asked: string[] = []
  const session = {
    did: OWNER,
    async fetchHandler(path: string) {
      asked.push(path)
      return new Response(JSON.stringify({ records: [
        { collection: 'place.stream.chat.message', rkey: 'm1', cid: 'c1', value: { text: 'Hi', createdAt: '2026-12-17T03:00:00Z' } },
        { collection: 'site.standard.document', rkey: 'd1', cid: 'c2', value: { title: 'A note' } },
        { collection: 'place.stream.chat.message', rkey: '../x', cid: 'c3', value: { text: 'bad key', createdAt: '2026-12-17T03:00:00Z' } },
      ] }))
    },
  } as unknown as OAuthSession
  const memberReads: string[] = []
  const transport = sessionTransport(session, async (space, repo) => { memberReads.push(`${space} ${repo}`); return [] })
  const own = await transport.list(OWNER)
  assert.deepEqual(own.map((e) => e.uri), [`${SPACE}/${OWNER}/place.stream.chat.message/m1`])
  assert.match(asked[0], /^\/xrpc\/com\.atproto\.space\.listRecords\?/)
  await transport.list(AGENT)
  assert.deepEqual(memberReads, [`${SPACE} ${AGENT}`])
})
