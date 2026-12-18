import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'
import { serveTangled, serveHostedTangled, AGENT, NEW_REPO_DID, OWNER } from './tangled-fixtures.mjs'

const NAME = 'example.test'
let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

async function settings(options) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  await serveTangled(context)
  const hosted = await serveHostedTangled(context, options)
  await context.route('https://example.test/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><h1>Live site</h1>' }))
  const page = await context.newPage()
  await page.goto(`${server.url}/harness`)
  await ready(page)
  await page.evaluate(([owner, name, repo]) => {
    const uri = `at://${owner}/org.tangled.repo.declaration/${name}`
    window.harnessRepo.set(uri, { uri, value: { $type: 'org.tangled.repo.declaration', repo, createdAt: '2026-12-01T00:00:00Z' } })
    window.harnessKeep()
  }, [OWNER, NAME, NEW_REPO_DID])
  await toGardens(page)
  const band = page.locator('.garden-band')
  await band.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Domain', { exact: true }).fill(NAME)
  await page.getByLabel('Repository').selectOption({ label: NAME })
  return { page, context, hosted, band }
}

async function website(options) {
  const opened = await settings(options)
  await opened.band.getByRole('button', { name: 'Website', exact: true }).click()
  return opened
}

const pushes = (hosted) => hosted.filter((e) => decodeURIComponent(e.url).endsWith(`/${NEW_REPO_DID}/git-receive-pack`))
const proposalsRead = (hosted) => hosted.some((e) => e.url.includes('org.tangled.review.patch'))
async function until(page, done, what) {
  const deadline = Date.now() + 10000
  while (!done()) { assert.ok(Date.now() < deadline, what); await page.waitForTimeout(50) }
}

test("the garden's empty repository gets its first commit once, with the permission given at sign-in", async () => {
  const { page, context, hosted, band } = await website({ emptyRepository: NAME })
  await until(page, () => proposalsRead(hosted), 'the proposals were never read')
  assert.equal(pushes(hosted).length, 1)
  assert.equal(pushes(hosted)[0].authorization, 'Bearer harness-token did:web:knot1.tangled.sh#tangled_knot org.tangled.git.receivePack')
  assert.match(pushes(hosted)[0].body, /^[0-9a-f]{4}0{40} [0-9a-f]{40} refs\/heads\/main\0/)
  await band.getByRole('button', { name: 'Content', exact: true }).click()
  await band.getByRole('button', { name: 'Website', exact: true }).click()
  await page.waitForTimeout(1000)
  assert.equal(pushes(hosted).length, 1, 'it was pushed to again')
  await context.close()
})

test('when the first commit is refused, Website says so', async () => {
  const { page, context, hosted } = await website({ emptyRepository: NAME, pushRefused: true })
  await page.getByText('knot1.tangled.sh answered 403.').waitFor({ timeout: 10000 })
  assert.equal(proposalsRead(hosted), false)
  await context.close()
})

test('choosing an empty repository in Settings writes nothing to it until Website is opened', async () => {
  const { page, context, hosted, band } = await settings({ emptyRepository: NAME })
  await page.getByLabel('Agent id').fill(AGENT)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await until(page, () => proposalsRead(hosted), "the agents' latest acts were never read")
  await page.waitForTimeout(1000)
  assert.equal(pushes(hosted).length, 0, 'a repository only chosen in Settings was pushed to')
  await band.getByRole('button', { name: 'Website', exact: true }).click()
  await until(page, () => pushes(hosted).length === 1, 'opening Website never gave it a first commit')
  await context.close()
})
