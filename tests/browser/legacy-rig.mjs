/**
 * Opening the old app (the `main` branch) signed in, for the characterization tests, or this app's harness.
 * Against the old app: GARDEN_PARITY_LEGACY=<its URL>, GARDEN_PARITY_LEGACY_IDP=<a Solid identity provider on
 * this machine>, GARDEN_PARITY_LEGACY_LOGIN=<email>:<password> of a test account there, and
 * GARDEN_PARITY_LEGACY_GARDEN=<the name of one of its gardens>. The sign-in drives a Community Solid Server's
 * own login and consent pages.
 */
export const LEGACY = process.env.GARDEN_PARITY_LEGACY
export const LEGACY_SEARCH_INDEX_SETUP = process.env.GARDEN_PARITY_LEGACY_SEARCH_INDEX_SETUP

/**
 * Rebuilds the old app's search index by its own server route. The old app rebuilds it from a webhook
 * after every edit; the rig has no webhook, so tests that edit notes leave it stale.
 */
export async function rebuildLegacySearchIndex() {
  if (!LEGACY_SEARCH_INDEX_SETUP) return
  const response = await fetch(LEGACY_SEARCH_INDEX_SETUP)
  if (!response.ok) throw new Error(`the old app's search index setup answered ${response.status}`)
}

/** Nothing leaves the machine; the old app's web fonts come from Google Fonts, so those may load. */
export async function localOnly(context) {
  await context.route('**/*', (route) => {
    const host = new URL(route.request().url()).hostname
    return ['127.0.0.1', 'localhost', 'fonts.googleapis.com', 'fonts.gstatic.com'].includes(host) ? route.continue() : route.abort()
  })
}

export async function signInToLegacy(page, base) {
  const [email, password] = process.env.GARDEN_PARITY_LEGACY_LOGIN.split(':')
  const idp = process.env.GARDEN_PARITY_LEGACY_IDP
  await page.goto(`${base}/login`, { waitUntil: 'networkidle' })
  await page.locator('input').first().fill(idp)
  await page.getByRole('option', { name: idp }).last().click()
  await page.getByRole('button', { name: /^Next/ }).click()
  await page.locator('input[type=password]').waitFor({ timeout: 15000 })
  await page.locator('input[type=email], input[name=email]').first().fill(email)
  await page.locator('input[type=password]').first().fill(password)
  await page.locator('button[type=submit]').first().click()
  await page.getByRole('button', { name: /authorize/i }).click()
  await page.waitForURL((u) => String(u).startsWith(base), { timeout: 20000 })
  await page.waitForTimeout(3000)
  await page.evaluate(() => window.next.router.push('/'))
  await page.getByText(process.env.GARDEN_PARITY_LEGACY_GARDEN, { exact: true }).first().click()
  await page.waitForTimeout(4000)
}

/** A garden's page, signed in, at `width`: the old app's garden, or this app's Gardens page. */
export async function openGardenPage(browser, base, width) {
  const context = await browser.newContext({ viewport: { width: LEGACY ? 1366 : width, height: 844 } })
  await localOnly(context)
  const page = await context.newPage()
  if (LEGACY) await signInToLegacy(page, base)
  else { await page.goto(`${base}/harness`); await page.locator('.garden-bar').first().waitFor() }
  await page.setViewportSize({ width, height: 844 })
  await page.waitForTimeout(600)
  return { page, context }
}

/** Makes a note named `name` from a garden's page: the old app's New dialog, or this app's New note and title. */
export async function makeNote(page, name) {
  if (LEGACY) {
    await page.getByRole('button', { name: /^New/ }).first().click()
    await page.locator('#name').fill(name)
    await page.getByRole('button', { name: 'Create' }).click()
    await page.waitForTimeout(3000)
  } else {
    await page.getByRole('button', { name: 'New note' }).click()
    await page.locator('#title').waitFor()
    await page.keyboard.type(name)
    await page.waitForTimeout(400)
  }
}
