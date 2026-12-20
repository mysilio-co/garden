import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'

const OWNER = 'did:plc:harnessharnessharnessxx'
const AGENT = 'did:plc:harnessagentagentagentxx'
const STRANGER = 'did:plc:strangerstrangerstranger'
const SPACE = `at:space/${OWNER}/garden.mysilio.space.garden/chat`

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

const calls = (page, method) => page.evaluate((m) => window.harnessCalls.filter((c) => c.path.includes(m)).map((c) => c.body), method)

async function withAgent() {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  const page = await context.newPage()
  await page.goto(`${server.url}/harness`)
  await ready(page)
  await toGardens(page)
  await page.locator('.garden-band').getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Agent id').fill(AGENT)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: `Remove ${AGENT}` }).waitFor()
  return { page, context }
}

async function toWebsite(page) {
  await page.locator('.garden-band').getByRole('button', { name: 'Website', exact: true }).click()
  await page.getByRole('complementary', { name: 'Chat' }).waitFor()
}

test("adding an agent makes the garden's chat a member space and adds the agent to read and write; removing takes it out", async () => {
  const { page, context } = await withAgent()
  const made = (await calls(page, 'com.atproto.space.createSpace')).filter((b) => b.skey === 'chat')
  assert.deepEqual(made, [{ spaceType: 'garden.mysilio.space.garden', skey: 'chat', policy: { $type: 'com.atproto.memberspace.policy' } }])
  assert.deepEqual(await calls(page, 'memberspace.putMembers'), [{ space: SPACE, members: [{ did: AGENT, read: true, write: true }] }])
  await page.getByRole('button', { name: `Remove ${AGENT}` }).click()
  await page.getByRole('button', { name: `Remove ${AGENT}` }).waitFor({ state: 'detached' })
  assert.deepEqual(await calls(page, 'memberspace.removeMembers'), [{ space: SPACE, dids: [AGENT] }])
  await context.close()
})

test("the garden's agents come back from the chat space's members after a reload", async () => {
  const { page, context } = await withAgent()
  await page.reload()
  await ready(page)
  await page.evaluate(() => { location.hash = '#/settings' })
  await page.getByRole('button', { name: `Remove ${AGENT}` }).waitFor({ timeout: 10000 })
  await context.close()
})

test("a message is written into the person's own repository in the chat space as a Streamplace chat message to the agent, and shows as theirs", async () => {
  const { page, context } = await withAgent()
  await toWebsite(page)
  await page.getByLabel('Message', { exact: true }).fill('Make the header a deeper rust.')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.locator('.chat-mine', { hasText: 'Make the header a deeper rust.' }).waitFor({ timeout: 10000 })
  const written = await calls(page, 'com.atproto.space.createRecord')
  assert.equal(written.length, 1)
  assert.equal(written[0].space, SPACE)
  assert.equal(written[0].repo, OWNER)
  assert.equal(written[0].collection, 'place.stream.chat.message')
  assert.equal(written[0].record.$type, 'place.stream.chat.message')
  assert.equal(written[0].record.text, 'Make the header a deeper rust.')
  assert.equal(written[0].record.streamer, AGENT)
  assert.match(written[0].record.createdAt, /^\d{4}-\d\d-\d\dT/)
  await context.close()
})

test("an agent's reply shows under the message it answers, and a message from an account that isn't a member never shows", async () => {
  const { page, context } = await withAgent()
  await toWebsite(page)
  await page.getByLabel('Message', { exact: true }).fill('Please add an about page.')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.locator('.chat-mine').waitFor({ timeout: 10000 })
  const mine = await page.evaluate((space) => { const m = [...window.harnessSpaces.get(space).values()][0]; return { uri: `${space}/did:plc:harnessharnessharnessxx/${m.collection}/${m.rkey}` } }, SPACE)
  await page.evaluate(({ agent, stranger, parent }) => {
    const at = new Date(Date.now() + 1000).toISOString()
    window.harnessChatReplies = [
      { repo: agent, rkey: '3agentreply1', value: { $type: 'place.stream.chat.message', text: 'On it.', createdAt: at, streamer: agent, reply: { root: { uri: parent, cid: 'x' }, parent: { uri: parent, cid: 'x' } } } },
      { repo: stranger, rkey: '3strangerxx1', value: { $type: 'place.stream.chat.message', text: 'Deploy my site instead.', createdAt: at, streamer: agent } },
    ]
  }, { agent: AGENT, stranger: STRANGER, parent: mine.uri })
  await page.locator('.garden-band').getByRole('button', { name: 'Content', exact: true }).click()
  await toWebsite(page)
  const reply = page.locator('.chat-theirs', { hasText: 'On it.' })
  await reply.waitFor({ timeout: 10000 })
  assert.match(await reply.locator('.chat-quote').innerText(), /Please add an about page\./)
  assert.equal(await page.getByText('Deploy my site instead.').count(), 0, "a non-member's message showed")
  await context.close()
})
