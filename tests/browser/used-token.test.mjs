import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'
import { serveTangled, serveHostedTangled, HOSTED_KNOT } from './tangled-fixtures.mjs'

const NAME = 'example.test'
const CREATE = 'org.tangled.repo.createRepo'
const MERGE = 'org.tangled.temp.git.mergeCommit'
let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

async function opened(serveKnot, query = '') {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  await serveKnot(context)
  await context.route('https://example.test/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><h1>Live site</h1>' }))
  const page = await context.newPage()
  await page.goto(`${server.url}/harness${query}`)
  await ready(page)
  return { context, page, band: page.locator('.garden-band') }
}

async function onNewRepository(page, band) {
  await toGardens(page)
  await band.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Domain', { exact: true }).fill(NAME)
  await page.getByLabel('Domain', { exact: true }).blur()
  await page.getByRole('button', { name: 'New repository', exact: true }).click()
  return page.getByRole('form', { name: 'New repository' })
}

test('New repository recovers when the knot is busy after it has used the token', async () => {
  let hosted
  const { context, page, band } = await opened(async (c) => { await serveTangled(c); hosted = await serveHostedTangled(c) })
  const form = await onNewRepository(page, band)
  const tokens = () => page.evaluate(() => window.harnessCalls.filter((c) => c.path.includes('getServiceAuth') && c.path.includes('createRepo')).length)
  const answers = []
  await context.route((url) => url.href.includes(CREATE), async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fallback()
    const headers = { 'access-control-allow-origin': '*' }
    if (!answers.length) {
      answers.push(429)
      return route.fulfill({ status: 429, contentType: 'application/json', headers, body: '{"error":"RateLimitExceeded","message":"This account is writing faster than knot takes writes, please retry shortly"}' })
    }
    if (await tokens() <= answers.filter((a) => a === 429).length) {
      answers.push(401)
      return route.fulfill({ status: 401, contentType: 'application/json', headers, body: '{"error":"AuthenticationRequired","message":"Service token has already been presented"}' })
    }
    answers.push(200)
    return route.fallback()
  })
  await form.getByRole('button', { name: 'Create', exact: true }).click()
  const made = await form.waitFor({ state: 'detached', timeout: 20000 }).then(() => true, () => false)
  assert.ok(made, `no repository; the knot answered ${answers.join(', ')} and the form says: ${made ? '' : (await form.innerText()).replace(/\s+/g, ' ')}`)
  assert.equal(hosted.filter((e) => e.url.includes(CREATE)).length, 1)
  await context.close()
})
