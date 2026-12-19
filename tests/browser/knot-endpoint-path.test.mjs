import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens, openFromGarden } from './helpers.mjs'
import { serveTangled, declareRepositories, SITE, FORK, KNOT, PLC, AGENT } from './tangled-fixtures.mjs'

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

const knotWithPath = (did) => ({
  '@context': ['https://www.w3.org/ns/did/v1'], id: did, alsoKnownAs: [],
  service: [
    { id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: KNOT },
    { id: '#tangled_knot', type: 'TangledKnot', serviceEndpoint: `${KNOT}/repo/r2gtlwcal4a3d57o4rmjp6gbae` },
  ],
})

async function withPathEndpoints() {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  const seen = await serveTangled(context)
  await context.route(`${PLC}/**`, (route) => {
    const did = decodeURIComponent(new URL(route.request().url()).pathname.slice(1))
    if (did !== SITE.repoDid && did !== FORK.repoDid) return route.fallback()
    return route.fulfill({ status: 200, contentType: 'application/did+ld+json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(knotWithPath(did)) })
  })
  const page = await context.newPage()
  await page.goto(`${server.url}/harness`)
  await ready(page)
  await declareRepositories(page)
  return { page, context, seen }
}

test("a repository whose identity names its knot with a path is listed, offered in a garden's settings, and read at the knot's own /xrpc", async () => {
  const { page, context, seen } = await withPathEndpoints()
  await toGardens(page)
  await page.locator('.garden-band').getByRole('link', { name: 'Settings', exact: true }).click()
  const picker = page.getByLabel('Repository')
  await page.waitForFunction(() => [...(document.querySelector('#garden-repository')?.options ?? [])].some((o) => o.textContent === 'site'), null, { timeout: 15000 }).catch(() => {})
  assert.ok((await picker.locator('option').allTextContents()).includes('site'), "the repository isn't offered in the garden's settings")
  await openFromGarden(page, 'Repositories')
  await page.getByRole('link', { name: 'site', exact: true }).or(page.getByRole('button', { name: 'site', exact: true })).first().waitFor({ timeout: 15000 })
  const knotCalls = seen.filter((s) => s.url.startsWith(KNOT)).map((s) => new URL(s.url).pathname)
  assert.ok(knotCalls.some((p) => p === '/xrpc/com.atproto.repo.getRecord'), `the manifest wasn't read at the knot's /xrpc: ${knotCalls.join(' ')}`)
  assert.ok(knotCalls.every((p) => p.startsWith('/xrpc/')), `a call went under the endpoint's path: ${knotCalls.filter((p) => !p.startsWith('/xrpc/')).join(' ')}`)
  await context.close()
})

test("a proposed change on a repository whose knot is named with a path still previews from the agent's copy", async () => {
  const { page, context } = await withPathEndpoints()
  await toGardens(page)
  await page.locator('.garden-band').getByRole('link', { name: 'Settings', exact: true }).click()
  await page.waitForFunction(() => [...(document.querySelector('#garden-repository')?.options ?? [])].some((o) => o.textContent === 'site'), null, { timeout: 15000 }).catch(() => {})
  await page.getByLabel('Repository').selectOption({ label: 'site' })
  await page.getByLabel('Agent id').fill(AGENT)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: `Remove ${AGENT}` }).waitFor()
  await page.locator('.garden-band').getByRole('button', { name: 'Website', exact: true }).click()
  await page.frameLocator('iframe[title="Proposed site preview"]').getByRole('heading', { name: 'Walk on the ridge' }).waitFor({ timeout: 15000 })
  await context.close()
})
