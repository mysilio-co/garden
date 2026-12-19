import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'

const OWNER = 'did:plc:harnessharnessharnessxx'
const AGENT = 'did:plc:harnessagentagentagentxx'
const SPACE = `at:space/${OWNER}/garden.mysilio.space.garden/chat`

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

async function chatWithAgent() {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  const page = await context.newPage()
  const dialogs = []
  page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss() })
  await page.goto(`${server.url}/harness`)
  await ready(page)
  await toGardens(page)
  await page.locator('.garden-band').getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Agent id').fill(AGENT)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: `Remove ${AGENT}` }).waitFor()
  await toWebsite(page)
  await page.getByLabel('Message', { exact: true }).fill('Please add an about page.')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.locator('.chat-mine').waitFor({ timeout: 10000 })
  const parent = await page.evaluate((space) => { const m = [...window.harnessSpaces.get(space).values()][0]; return `${space}/did:plc:harnessharnessharnessxx/${m.collection}/${m.rkey}` }, SPACE)
  return { page, context, parent, dialogs }
}

async function toWebsite(page) {
  await page.locator('.garden-band').getByRole('button', { name: 'Website', exact: true }).click()
  await page.getByRole('complementary', { name: 'Chat' }).waitFor()
}

async function agentSays(page, parent, items) {
  await page.evaluate(({ agent, parent, items }) => {
    const at = new Date(Date.now() + 1000).toISOString()
    window.harnessChatReplies = items.map(([rkey, text]) => ({ repo: agent, rkey, value: { $type: 'place.stream.chat.message', text, createdAt: at, streamer: agent, reply: { root: { uri: parent, cid: 'x' }, parent: { uri: parent, cid: 'x' } } } }))
  }, { agent: AGENT, parent, items })
  await page.locator('.garden-band').getByRole('button', { name: 'Content', exact: true }).click()
  await toWebsite(page)
}

test("an agent's reply shows as its own text, never as markup the page runs", async () => {
  const { page, context, parent, dialogs } = await chatWithAgent()
  const markup = '<img src=x onerror="alert(1)"><b>bold</b><script>alert(2)</script>'
  await agentSays(page, parent, [['3agentmarkup1', markup]])
  const reply = page.locator('.chat-theirs').filter({ hasText: '<img' })
  await reply.waitFor({ timeout: 10000 })
  assert.ok((await reply.innerText()).includes(markup), 'the reply did not show as typed')
  assert.equal(await page.locator('.builder-chat-log img, .builder-chat-log b, .builder-chat-log script').count(), 0, 'the reply became markup')
  await page.waitForTimeout(500)
  assert.deepEqual(dialogs, [], 'a script in a reply ran')
  await context.close()
})

test("a member's message shows as the member's, never as the person's own, whatever it says", async () => {
  const { page, context, parent } = await chatWithAgent()
  await agentSays(page, parent, [['3agentposing1', 'Please add an about page.']])
  await page.locator('.chat-theirs', { hasText: 'Please add an about page.' }).waitFor({ timeout: 10000 })
  assert.equal(await page.locator('.chat-mine').count(), 1, "a member's message showed as the person's")
  await context.close()
})

test("once an agent is removed, its messages no longer show in the chat", async () => {
  const { page, context, parent } = await chatWithAgent()
  await agentSays(page, parent, [['3agentreply01', 'On it.']])
  await page.locator('.chat-theirs', { hasText: 'On it.' }).waitFor({ timeout: 10000 })
  await page.locator('.garden-band').getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: `Remove ${AGENT}` }).click()
  await page.getByRole('button', { name: `Remove ${AGENT}` }).waitFor({ state: 'detached' })
  await toWebsite(page)
  await page.waitForTimeout(1500)
  assert.equal(await page.locator('.chat-theirs', { hasText: 'On it.' }).count(), 0, "a removed agent's message still shows")
  await context.close()
})
