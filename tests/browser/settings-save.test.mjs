import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'
import { serveTangled, serveHostedTangled } from './tangled-fixtures.mjs'

const DOMAIN = 'example.test'

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

const form = (page, name) => page.getByRole('form', { name })
const chosen = (page, label) => page.getByLabel(label, { exact: true }).evaluate((s) => s.selectedOptions[0]?.textContent ?? '')

async function toSettings(page) {
  await toGardens(page)
  await page.locator('.garden-band').getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByRole('heading', { name: /settings$/ }).waitFor()
}

async function open() {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  await serveTangled(context)
  await serveHostedTangled(context)
  const page = await context.newPage()
  await page.goto(`${server.url}/harness`)
  await ready(page)
  await toSettings(page)
  await page.getByLabel('Domain', { exact: true }).fill(DOMAIN)
  await page.getByLabel('Domain', { exact: true }).blur()
  return { page, context }
}

async function choosePublicationAndRepository(page) {
  await page.getByRole('button', { name: 'New publication', exact: true }).click()
  await form(page, 'New publication').getByLabel('Name', { exact: true }).fill('Field notes')
  await form(page, 'New publication').getByRole('button', { name: 'Create', exact: true }).click()
  await form(page, 'New publication').waitFor({ state: 'detached', timeout: 10000 })
  await page.getByRole('button', { name: 'New repository', exact: true }).click()
  await form(page, 'New repository').getByRole('button', { name: 'Create', exact: true }).click()
  await form(page, 'New repository').waitFor({ state: 'detached', timeout: 10000 })
  assert.match(await chosen(page, 'Publication'), /Field notes/, 'the new publication is not chosen before saving')
  assert.equal(await chosen(page, 'Repository'), DOMAIN, 'the new repository is not chosen before saving')
}

async function reloadToSettings(page) {
  await page.reload()
  await ready(page)
  await toSettings(page)
  await page.waitForFunction(() => !document.querySelector('#garden-publication')?.disabled && !document.querySelector('#garden-repository')?.disabled, null, { timeout: 10000 })
}

test('a publication and a repository chosen in settings and saved are still chosen after a reload', async () => {
  const { page, context } = await open()
  await choosePublicationAndRepository(page)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('status').filter({ hasText: /^Saved$/ }).waitFor({ timeout: 10000 })
  await reloadToSettings(page)
  assert.match(await chosen(page, 'Publication'), /Field notes/, 'the saved publication is gone after a reload')
  assert.equal(await chosen(page, 'Repository'), DOMAIN, 'the saved repository is gone after a reload')
  await context.close()
})

test('a change made after saving and not saved is gone after a reload, and the saved choice stays', async () => {
  const { page, context } = await open()
  await choosePublicationAndRepository(page)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('status').filter({ hasText: /^Saved$/ }).waitFor({ timeout: 10000 })
  await page.getByLabel('Publication', { exact: true }).selectOption('')
  await reloadToSettings(page)
  assert.match(await chosen(page, 'Publication'), /Field notes/, 'an unsaved change replaced the saved publication')
  await context.close()
})
