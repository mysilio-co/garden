import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, toGardens, openPublish, ready } from './helpers.mjs'

const DOMAIN = 'example.test'
const AGENT = 'did:plc:agentsexampletestagentsx'

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

async function open(viewport = { width: 1360, height: 768 }) {
  const context = await browser.newContext({ viewport })
  const siteRequests = []
  await context.route(`https://${DOMAIN}/**`, (route) => {
    siteRequests.push(route.request().url())
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Example</title><h1>Example site</h1>' })
  })
  const page = await context.newPage()
  await page.goto(`${server.url}/harness`)
  await ready(page)
  return { page, context, siteRequests }
}

const band = (page) => page.locator('header[aria-label$=" site"]')
const toggle = (page, name) => band(page).getByRole('group', { name: 'View' }).getByRole('button', { name, exact: true })
const builder = (page) => page.getByRole('region', { name: 'Website builder' })
const chat = (page) => page.getByRole('complementary', { name: 'Chat' })
const writes = (page) => page.evaluate(() => window.harnessCalls.filter((c) => /com\.atproto\.(repo|space)\.(put|create|delete|apply|upload)/.test(c.path)).length)

async function settings(page) {
  await band(page).getByRole('link', { name: 'Settings' }).click()
  await page.getByRole('heading', { name: /settings$/ }).waitFor()
}

async function setUpSite(page, { domain = `https://${DOMAIN}/blog`, agent = true } = {}) {
  await toGardens(page)
  await settings(page)
  await page.getByLabel('Domain', { exact: true }).fill(domain)
  await page.getByLabel('Domain', { exact: true }).blur()
  if (agent) {
    await page.getByLabel('Agent id').fill(AGENT)
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await page.getByRole('button', { name: `Remove ${AGENT}` }).waitFor()
  }
}

test("a garden's page has the site header: no website yet, Content pressed, and a Settings link", async () => {
  const { page, context } = await open()
  await toGardens(page)
  await band(page).waitFor()
  assert.match(await band(page).innerText(), /No website/)
  assert.equal(await toggle(page, 'Content').getAttribute('aria-pressed'), 'true')
  assert.equal(await toggle(page, 'Website').getAttribute('aria-pressed'), 'false')
  assert.equal(await band(page).getByRole('link', { name: 'Settings' }).getAttribute('href'), '#/settings')
  await context.close()
})

test('Content and Website switch the view, by click and by keyboard', async () => {
  const { page, context } = await open()
  await toGardens(page)
  await toggle(page, 'Website').click()
  await builder(page).waitFor()
  assert.equal(await toggle(page, 'Website').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.evaluate(() => location.hash), '#/website')
  await toggle(page, 'Content').focus()
  await page.keyboard.press('Enter')
  await builder(page).waitFor({ state: 'detached', timeout: 5000 })
  await page.getByText('Nothing here yet.').waitFor({ timeout: 5000 })
  assert.equal(await toggle(page, 'Content').getAttribute('aria-pressed'), 'true')
  await toggle(page, 'Website').focus()
  await page.keyboard.press('Space')
  await builder(page).waitFor({ timeout: 5000 })
  await context.close()
})

test('settings take a domain, cut to its host, and list agents with no duplicate; the header shows both', async () => {
  const { page, context } = await open()
  await setUpSite(page)
  assert.equal(await page.getByLabel('Domain', { exact: true }).inputValue(), DOMAIN)
  assert.equal(await band(page).getByRole('link', { name: 'Settings' }).getAttribute('aria-current'), 'page')
  const agents = page.getByRole('group', { name: 'Agents' })
  await page.getByLabel('Agent id').fill(`@${AGENT}`)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await agents.getByRole('button', { name: `Remove ${AGENT}` }).waitFor()
  assert.equal(await agents.getByRole('button', { name: `Remove ${AGENT}` }).count(), 1, 'the same agent was listed twice')
  assert.equal(await band(page).getByRole('link', { name: new RegExp(DOMAIN.replace('.', '\\.')) }).getAttribute('href'), `https://${DOMAIN}/`)
  assert.doesNotMatch(await band(page).innerText(), /deploy/i)
  assert.ok(await band(page).getByLabel('1 agent').isVisible())
  await agents.getByRole('button', { name: `Remove ${AGENT}` }).click()
  await agents.getByRole('button', { name: `Remove ${AGENT}` }).waitFor({ state: 'detached' })
  assert.equal(await band(page).getByLabel(/agents?$/).count(), 0)
  await context.close()
})

test("a publication chosen in settings names the garden's site in the header", async () => {
  const { page, context } = await open()
  await toGardens(page)
  await page.getByRole('button', { name: 'New note' }).click()
  await page.locator('#title').waitFor()
  await page.keyboard.type('Moss')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Green.')
  await page.waitForTimeout(600)
  await openPublish(page, 'A publication…')
  await page.getByLabel('Name', { exact: true }).fill('Field notes')
  await page.getByLabel('Web address').fill(`https://${DOMAIN}/blog`)
  await page.locator('.dialog').getByRole('button', { name: 'Publish', exact: true }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await toGardens(page)
  await settings(page)
  await page.getByLabel('Publication', { exact: true }).selectOption({ label: `${DOMAIN} · Field notes` })
  assert.match(await band(page).innerText(), /Field notes/)
  await context.close()
})

test("the website builder shows the garden's site on the left and the chat on the right; Reload loads it again", async () => {
  const { page, context, siteRequests } = await open()
  await setUpSite(page)
  await toggle(page, 'Website').click()
  const frame = page.frameLocator(`iframe[title="${DOMAIN} preview"]`)
  await frame.getByRole('heading', { name: 'Example site' }).waitFor()
  assert.equal(await page.locator(`iframe[title="${DOMAIN} preview"]`).getAttribute('src'), `https://${DOMAIN}/`)
  const preview = await page.locator(`iframe[title="${DOMAIN} preview"]`).boundingBox()
  const pane = await chat(page).boundingBox()
  assert.ok(preview.x + preview.width <= pane.x + 1, 'the preview is not left of the chat')
  const loads = siteRequests.filter((u) => u === `https://${DOMAIN}/`).length
  await page.getByRole('button', { name: 'Reload' }).click()
  await frame.getByRole('heading', { name: 'Example site' }).waitFor()
  await page.waitForTimeout(300)
  assert.ok(siteRequests.filter((u) => u === `https://${DOMAIN}/`).length > loads, 'Reload did not load the site again')
  await context.close()
})

test('with no website the builder says so', async () => {
  const { page, context } = await open()
  await toGardens(page)
  await toggle(page, 'Website').click()
  await builder(page).getByText('No website').waitFor()
  assert.equal(await builder(page).locator('iframe').count(), 0)
  await context.close()
})

test('the chat says No agents and sends nothing, then opens for a message once an agent is listed', async () => {
  const { page, context } = await open()
  await setUpSite(page, { agent: false })
  await toggle(page, 'Website').click()
  await chat(page).getByText('No agents').waitFor()
  assert.ok(await chat(page).getByLabel('Message').isDisabled())
  assert.ok(await chat(page).getByRole('button', { name: 'Send' }).isDisabled())
  await band(page).getByRole('link', { name: 'Settings' }).click()
  await page.getByLabel('Agent id').fill(AGENT)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: `Remove ${AGENT}` }).waitFor()
  await toggle(page, 'Website').click()
  await chat(page).getByText('No agents').waitFor({ state: 'detached' })
  assert.ok(await chat(page).getByLabel('Message').isEnabled())
  assert.ok(await chat(page).getByRole('button', { name: 'Send' }).isDisabled(), 'Send is enabled with nothing written')
  await context.close()
})

test("the builder writes nothing to the person's server, and settings write only the agent's membership of the chat space", async () => {
  const { page, context } = await open()
  await page.waitForTimeout(1200)
  await setUpSite(page)
  const made = await page.evaluate(() => window.harnessCalls.filter((c) => /createSpace|memberspace\.(put|remove)Members/.test(c.path)).map((c) => c.body.skey ?? c.body.members?.map((m) => m.did).join(' ')))
  assert.deepEqual(made.filter((m) => m !== 'main'), ['chat', AGENT])
  const before = await writes(page)
  await toggle(page, 'Website').click()
  await builder(page).waitFor()
  await page.waitForTimeout(800)
  assert.equal(await writes(page), before)
  await context.close()
})

test('on a phone the preview sits above the chat, and nothing runs off the side', async () => {
  const { page, context } = await open({ width: 390, height: 844 })
  await setUpSite(page)
  await page.evaluate(() => { location.hash = '#/website' })
  await builder(page).waitFor()
  await page.waitForTimeout(400)
  const preview = await page.locator('.builder-preview').boundingBox()
  const pane = await chat(page).boundingBox()
  assert.ok(preview.y + preview.height <= pane.y + 1, 'the preview is not above the chat')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'the page scrolls sideways')
  await context.close()
})
