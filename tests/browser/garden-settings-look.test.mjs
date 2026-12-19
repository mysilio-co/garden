import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, ready, toGardens } from './helpers.mjs'

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

const luminance = (rgb) => {
  const [r, g, b] = rgb.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number).map((c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

async function backgroundOf(el) {
  return el.evaluate((node) => {
    for (let n = node; n; n = n.parentElement) {
      const c = getComputedStyle(n).backgroundColor
      if (c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c)) return c
    }
    return 'rgb(255, 255, 255)'
  })
}

test("an agent's Remove button can be read against the settings page", async () => {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  const page = await context.newPage()
  await page.goto(`${server.url}/harness`)
  await ready(page)
  await toGardens(page)
  await page.locator('.garden-band').getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Agent id').fill('did:plc:ab3siteagentexamplexyz')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const remove = page.getByRole('button', { name: 'Remove did:plc:ab3siteagentexamplexyz' })
  await remove.waitFor()
  const color = await remove.evaluate((n) => getComputedStyle(n).color)
  const ratio = contrast(color, await backgroundOf(remove))
  assert.ok(ratio >= 4.5, `Remove reads at ${ratio.toFixed(2)}:1 (${color})`)
  await context.close()
})

test('on a phone, Approve for a proposed change sits inside the screen', async () => {
  const { serveTangled, declareRepositories, AGENT } = await import('./tangled-fixtures.mjs')
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  await serveTangled(context)
  const page = await context.newPage()
  await page.goto(`${server.url}/harness`)
  await ready(page)
  await declareRepositories(page)
  await toGardens(page)
  await page.locator('.garden-band').getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByLabel('Repository').selectOption({ label: 'site' })
  await page.getByLabel('Agent id').fill(AGENT)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.locator('.garden-band').getByRole('button', { name: 'Website', exact: true }).click()
  await page.getByTitle('Proposed site preview').waitFor({ timeout: 15000 })
  const approve = await page.getByRole('button', { name: 'Approve', exact: true }).boundingBox()
  assert.ok(approve && approve.x >= 0 && approve.x + approve.width <= 390, `Approve at ${JSON.stringify(approve)}`)
  await context.close()
})
