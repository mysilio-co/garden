import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

async function settings(query = '') {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  const page = await context.newPage()
  await page.goto(`${server.url}/harness${query}`)
  await ready(page)
  await toGardens(page)
  await page.locator('.garden-band').getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Domain', { exact: true }).fill('example.test')
  await page.getByLabel('Domain', { exact: true }).blur()
  return { page, context }
}

const form = (page) => page.getByRole('form', { name: 'New publication' })

test("a garden's settings make a new publication, and it becomes the garden's publication", async () => {
  const { page, context } = await settings()
  await page.getByRole('button', { name: 'New publication', exact: true }).click()
  assert.equal(await form(page).getByLabel('Web address').inputValue(), 'https://example.test')
  await form(page).getByLabel('Name', { exact: true }).fill('Field notes')
  await form(page).getByLabel('Description').fill('Walks, by season.')
  await form(page).getByRole('button', { name: 'Create', exact: true }).click()
  await form(page).waitFor({ state: 'detached', timeout: 10000 })
  const puts = await page.evaluate(() => window.harnessCalls.filter((c) => c.path.includes('com.atproto.repo.putRecord') && c.body?.collection === 'site.standard.publication').map((c) => c.body))
  assert.equal(puts.length, 1, `${puts.length} publication writes`)
  assert.equal(puts[0].record.name, 'Field notes')
  assert.equal(puts[0].record.url, 'https://example.test')
  assert.equal(puts[0].record.description, 'Walks, by season.')
  const chosen = await page.getByLabel('Publication', { exact: true }).evaluate((s) => s.selectedOptions[0]?.textContent)
  assert.match(chosen ?? '', /Field notes/, "the new publication isn't the garden's publication")
  await context.close()
})

test('without the publishing grant, New publication asks the server and comes back to settings', async () => {
  const { page, context } = await settings('?scope=signin')
  await page.getByRole('button', { name: 'New publication', exact: true }).click()
  const ask = form(page).getByRole('button', { name: 'Continue to your server', exact: true })
  await ask.waitFor({ timeout: 10000 })
  await ask.click()
  assert.equal(await page.evaluate(() => sessionStorage.getItem('garden:pending-view')), '#/settings')
  const puts = await page.evaluate(() => window.harnessCalls.filter((c) => c.path.includes('putRecord') && c.body?.collection === 'site.standard.publication').length)
  assert.equal(puts, 0)
  await context.close()
})
