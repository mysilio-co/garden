import { after, before, test } from 'node:test'
import { serve, launch, ready, toGardens } from './helpers.mjs'
import { serveTangled, declareRepositories, AGENT, OWNER } from './tangled-fixtures.mjs'

const SPACE = `at:space/${OWNER}/garden.mysilio.space.garden/chat`
const PROPOSAL_TITLE = 'Merge the new header'

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

const band = (page) => page.locator('.garden-band')

async function gardenWithAgent(options = {}) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  await serveTangled(context, options)
  const page = await context.newPage()
  await page.goto(`${server.url}/harness`)
  await ready(page)
  await declareRepositories(page)
  await toGardens(page)
  await band(page).getByRole('link', { name: 'Settings', exact: true }).click()
  if (options.repository) {
    await page.getByLabel('Domain', { exact: true }).fill('example.test')
    await page.getByLabel('Repository').selectOption({ label: 'site' })
  }
  await page.getByLabel('Agent id').fill(AGENT)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: `Remove ${AGENT}` }).waitFor()
  return { page, context }
}

test("the garden band shows, beside the agent, the title of the agent's open proposal", async () => {
  const { page, context } = await gardenWithAgent({ repository: true })
  await band(page).getByRole('button', { name: 'Website', exact: true }).click()
  await page.locator('iframe[title="Proposed site preview"]').waitFor({ timeout: 15000 })
  await band(page).getByRole('button', { name: 'Content', exact: true }).click()
  await band(page).getByText(PROPOSAL_TITLE, { exact: true }).waitFor({ timeout: 15000 })
  await context.close()
})

test("with no open proposal, the garden band shows, beside the agent, the agent's latest chat message", async () => {
  const { page, context } = await gardenWithAgent({ noProposal: true })
  await band(page).getByRole('button', { name: 'Website', exact: true }).click()
  await page.getByLabel('Message', { exact: true }).fill('Please add an about page.')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.locator('.chat-mine').waitFor({ timeout: 10000 })
  const parent = await page.evaluate(({ space, owner }) => { const m = [...window.harnessSpaces.get(space).values()][0]; return `${space}/${owner}/${m.collection}/${m.rkey}` }, { space: SPACE, owner: OWNER })
  await page.evaluate(({ agent, parent }) => {
    const at = new Date(Date.now() + 1000).toISOString()
    window.harnessChatReplies = [{ repo: agent, rkey: '3agentlatest1', value: { $type: 'place.stream.chat.message', text: 'On it.', createdAt: at, streamer: agent, reply: { root: { uri: parent, cid: 'x' }, parent: { uri: parent, cid: 'x' } } } }]
  }, { agent: AGENT, parent })
  await band(page).getByRole('button', { name: 'Content', exact: true }).click()
  await band(page).getByRole('button', { name: 'Website', exact: true }).click()
  await page.locator('.chat-theirs', { hasText: 'On it.' }).waitFor({ timeout: 10000 })
  await band(page).getByRole('button', { name: 'Content', exact: true }).click()
  await band(page).getByText('On it.', { exact: true }).waitFor({ timeout: 15000 })
  await context.close()
})
