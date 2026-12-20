import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens, openPublish } from './helpers.mjs'
import { serveTangled, serveHostedTangled, serveTangledApi, declareRepositories, AGENT } from './tangled-fixtures.mjs'

const ASKS = /your server|permission|authori[sz]e|allow/i

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

async function open(query) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  await serveTangled(context)
  await serveHostedTangled(context)
  await serveTangledApi(context)
  await context.route('https://example.test/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><h1>Live site</h1>' }))
  const page = await context.newPage()
  const left = []
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame() && new URL(frame.url()).origin !== new URL(server.url).origin) left.push(frame.url()) })
  await page.goto(`${server.url}/harness${query}`)
  await ready(page)
  await declareRepositories(page)
  await toGardens(page)
  const asks = []
  const look = async (where) => { for (const name of await page.getByRole('button', { name: ASKS }).allTextContents()) asks.push(`${where}: ${name}`) }
  return { page, context, look, none: () => { assert.deepEqual(asks, []); assert.deepEqual(left, []) } }
}

const form = (page, name) => page.getByRole('form', { name })
const band = (page) => page.locator('.garden-band')
const toSettings = (page) => band(page).getByRole('link', { name: 'Settings', exact: true }).click()

test('after sign-in, everything up to Approve and Publish works without another request for permission', async () => {
  const { page, context, look, none } = await open('?merge')
  await toSettings(page)
  await page.getByLabel('Domain', { exact: true }).fill('example.test')
  await page.getByLabel('Domain', { exact: true }).blur()
  for (const name of ['New publication', 'New repository']) {
    await page.getByRole('button', { name, exact: true }).click()
    await look(name)
    if (name === 'New publication') await form(page, name).getByLabel('Name', { exact: true }).fill('Field notes')
    await form(page, name).getByRole('button', { name: 'Create', exact: true }).click()
    await form(page, name).waitFor({ state: 'detached', timeout: 10000 })
  }
  await page.getByLabel('Repository').selectOption({ label: 'site' })
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('status').filter({ hasText: /^Saved$/ }).waitFor({ timeout: 10000 })
  await look('Save')
  await page.getByLabel('Agent id').fill(AGENT)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: `Remove ${AGENT}` }).waitFor()

  await band(page).getByRole('button', { name: 'Website', exact: true }).click()
  await page.getByLabel('Message', { exact: true }).fill('The ferry leaves at dawn.')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.locator('.chat-mine').waitFor({ timeout: 10000 })
  await look('the chat')
  await page.getByRole('button', { name: 'Approve', exact: true }).click({ timeout: 15000 })
  await page.getByRole('status').filter({ hasText: /^Approved$/ }).waitFor({ timeout: 10000 })
  await look('Approve')

  await toGardens(page)
  await page.getByRole('button', { name: 'New note' }).click()
  await page.locator('#title').waitFor()
  await page.keyboard.type('Moss')
  await page.keyboard.press('Enter')
  await page.keyboard.type('On the north side.')
  await openPublish(page, 'A publication…')
  const dialog = page.getByRole('dialog')
  await dialog.getByText('Field notes').waitFor({ timeout: 10000 })
  await look('Publish')
  none()
  await context.close()
})

test("what sign-in didn't grant is said where it is missing, with no button to another server", async () => {
  const { page, context, look, none } = await open('?scope=narrow')
  await toSettings(page)
  for (const name of ['New publication', 'New repository']) {
    await page.getByRole('button', { name, exact: true }).click()
    await form(page, name).getByText('Not allowed at sign-in', { exact: true }).waitFor({ timeout: 10000 })
    assert.ok(await form(page, name).getByRole('button', { name: 'Create', exact: true }).isDisabled())
    await look(name)
  }
  await page.goto(`${server.url}/harness?scope=narrow#/publications`)
  await page.getByRole('button', { name: 'New publication', exact: true }).click()
  await page.getByText('Not allowed at sign-in', { exact: true }).waitFor({ timeout: 10000 })
  await look('Publications')
  none()
  await context.close()
})
