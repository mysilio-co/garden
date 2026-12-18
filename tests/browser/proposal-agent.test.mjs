import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'
import { serveTangled, declareRepositories, AGENT } from './tangled-fixtures.mjs'

const HANDLE = 'builder.agent.test'

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

async function builder(options = {}) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  await serveTangled(context, options)
  await context.route('https://example.test/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><h1>Live site</h1>' }))
  const page = await context.newPage()
  await page.goto(`${server.url}/harness`)
  await ready(page)
  await declareRepositories(page)
  await toGardens(page)
  await page.locator('.garden-band').getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Domain', { exact: true }).fill('example.test')
  await page.getByLabel('Repository').selectOption({ label: 'site' })
  await page.getByLabel('Agent id').fill(AGENT)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.locator('.garden-band').getByRole('button', { name: 'Website', exact: true }).click()
  await page.locator('iframe[title="Proposed site preview"]').waitFor({ timeout: 15000 })
  return { page, context }
}

const bar = (page) => page.locator('.builder-preview-bar').filter({ has: page.getByRole('button', { name: 'Approve', exact: true }) })

test('beside Approve, the website builder names the agent that made the shown proposal by its handle', async () => {
  const { page, context } = await builder({ agentHandle: HANDLE })
  await bar(page).waitFor()
  await bar(page).getByText(HANDLE, { exact: true }).waitFor({ timeout: 10000 })
  await context.close()
})

test('when the agent has no handle, the website builder names it beside Approve by its DID', async () => {
  const { page, context } = await builder()
  await bar(page).waitFor()
  await bar(page).getByText(AGENT, { exact: true }).waitFor({ timeout: 10000 })
  await context.close()
})
