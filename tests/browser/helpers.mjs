import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const ROOT = fileURLToPath(new URL('../../out-harness/', import.meta.url))
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain', '.json': 'application/json' }

/** Writes a built site's files (lib/site.ts buildSite's map) into a new temporary folder, for serve(). */
export function writeSite(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'garden-site-test-'))
  for (const [p, text] of files) {
    const file = path.join(dir, p)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, text)
  }
  return dir
}

/** Serves a folder (default out-harness/, built by `GARDEN_HARNESS=1 next build`) on a free port on
 * 127.0.0.1. A path without an extension is served from its index.html or its .html file. */
export function serve(root = ROOT) {
  root = path.resolve(root) + path.sep
  if (root === ROOT && !fs.existsSync(path.join(ROOT, 'harness.html'))) throw new Error('out-harness/harness.html is missing: run `npm run test:browser`, which builds it')
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    if (p.endsWith('/')) p += 'index'
    let file = path.join(root, p)
    if (!file.startsWith(root)) { res.writeHead(403); return res.end() }
    const isFile = (f) => fs.existsSync(f) && fs.statSync(f).isFile()
    if (!isFile(file)) file = isFile(file + '.html') ? file + '.html' : path.join(file, 'index.html')
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end() }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' })
    fs.createReadStream(file).pipe(res)
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    resolve({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })
  }))
}

/** Chromium from CHROMIUM (a path to the browser) if set, else the one `npx playwright-core install chromium` fetched. */
export function launch() {
  return chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {})
}

/**
 * Back to the Gardens page, where New note is. It goes by the page's address, since a note's address
 * shows the garden header for a moment while the notes load.
 */
export async function toGardens(page) {
  const atTheGardensPage = await page.evaluate(() => ['', '#', '#/'].includes(location.hash))
  if (atTheGardensPage && await page.getByRole('button', { name: 'New note' }).isVisible().catch(() => false)) return
  const inNav = page.getByRole('navigation', { name: 'Sections' }).first().getByRole('button', { name: 'Gardens', exact: true })
  if (await inNav.isVisible().catch(() => false)) await inNav.click()
  else {
    await page.getByRole('button', { name: 'Open sidebar' }).filter({ visible: true }).first().click()
    await page.waitForTimeout(400)
    await page.getByRole('dialog').getByRole('button', { name: 'Gardens', exact: true }).click()
    await page.waitForTimeout(400)
  }
  await page.getByRole('button', { name: 'New note' }).waitFor()
}

/** A note's Publish is the old NoteHeader's menu: "Publish", then a choice ("A publication…", "Publish again…", "Unpublish"). */
export async function openPublish(page, item) {
  await page.locator('.garden-bar').getByRole('button', { name: 'Publish', exact: true }).click()
  await page.getByRole('menuitem', { name: item }).or(page.getByRole('button', { name: item, exact: true })).first().click()
}

/** The app is drawn: a page header is on screen, whichever page opened. */
export const ready = (page) => page.locator('.garden-bar').first().waitFor()
