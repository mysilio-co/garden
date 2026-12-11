// Loading the app while it can't yet tell whether anyone is signed in. Found in use: every load showed
// the login screen for a moment, even with a session stored. The test holds the browser's database
// (where a stored session is read from) with a session marked as stored, so the check never settles, then watches every change to
// the page from its first byte: the login must never appear, and the old app's loader shows instead.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch } from './helpers.mjs'

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

test('until the stored session is known, a load shows the loader and never the login, not for a frame', async () => {
  const html = await (await fetch(`${server.url}/`)).text()
  assert.doesNotMatch(html, /Welcome to/, 'the page as served already holds the login')

  const context = await browser.newContext({ viewport: { width: 1366, height: 844 } })
  await context.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort())
  await context.addInitScript(() => {
    // A session is stored (the OAuth client's own marker), and reading it back never answers:
    // the session check waits, as it does on a slow connection.
    localStorage.setItem('@@atproto/oauth-client-browser(sub)', 'did:plc:abcdefghijklmnopqrstuvwx')
    indexedDB.open = () => new EventTarget()
    window.__sawLogin = false
    const look = () => { if (document.body && /Welcome to/.test(document.body.innerText || document.body.textContent)) window.__sawLogin = true }
    new MutationObserver(look).observe(document, { subtree: true, childList: true, characterData: true })
    document.addEventListener('DOMContentLoaded', look)
  })
  const page = await context.newPage()
  await page.goto(`${server.url}/`)
  await page.waitForTimeout(2000)
  assert.equal(await page.evaluate(() => window.__sawLogin), false, 'the login showed while the session was still unknown')
  assert.equal(await page.getByRole('textbox').count(), 0, 'a sign-in field shows while the session is unknown')
  assert.ok(await page.locator('svg, [role=status], [aria-label="Loading"]').count() > 0, 'no loader while the session is unknown')
  await context.close()
})
