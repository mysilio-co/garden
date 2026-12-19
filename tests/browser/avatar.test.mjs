import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, toGardens, ready, solidColourPng } from './helpers.mjs'

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

const HARNESS_DID = 'did:plc:harnessharnessharnessxx'
const PROFILE_URI = `at://${HARNESS_DID}/app.bsky.actor.profile/self`
const AVATAR_CID = 'bafkreiavatarkeptbytheharnessserver'
const AVATAR_PNG = solidColourPng(8, 8, [200, 60, 120])

/** The harness's saved server, holding a Bluesky profile whose avatar is AVATAR_PNG. */
const serverWithAProfilePicture = {
  repo: [[PROFILE_URI, { uri: PROFILE_URI, value: { $type: 'app.bsky.actor.profile', avatar: { $type: 'blob', ref: { $link: AVATAR_CID }, mimeType: 'image/png', size: AVATAR_PNG.length } } }]],
  blobs: [[AVATAR_CID, { mimeType: 'image/png', base64: AVATAR_PNG.toString('base64') }]],
}

/** Opens the harness. With a saved server, it is seeded before the app first loads and kept across reloads. */
async function open(savedServer) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  if (savedServer) {
    await context.addInitScript((seed) => {
      if (!sessionStorage.getItem('harness:server')) sessionStorage.setItem('harness:server', seed)
    }, JSON.stringify(savedServer))
  }
  const page = await context.newPage()
  await page.goto(`${server.url}/harness`)
  await ready(page)
  return { page, context }
}

/**
 * Each place the person's picture is drawn, on screen: the nav foot beside their name, a note card's
 * byline and the note header's byline. For each, whether it shows a decoded image or the grey icon,
 * and its size.
 */
const picturesOnScreen = (page) => page.evaluate(() => {
  const onScreen = (el) => { const box = el.getBoundingClientRect(); return box.width > 0 && box.height > 0 }
  const placeOf = (el) => el.closest('.garden-card') ? 'card' : el.closest('.garden-bar') ? 'note header' : el.closest('.border-t') ? 'nav foot' : 'elsewhere'
  const images = [...document.querySelectorAll('img.rounded-full')].filter(onScreen).map((img) => ({
    place: placeOf(img), kind: 'image', size: Math.round(img.getBoundingClientRect().width), alt: img.getAttribute('alt'), decoded: img.complete && img.naturalWidth > 0,
  }))
  const icons = [...document.querySelectorAll('span.rounded-full > svg')].map((svg) => svg.parentElement).filter(onScreen).map((span) => ({
    place: placeOf(span), kind: 'icon', size: Math.round(span.getBoundingClientRect().width),
  }))
  return [...images, ...icons]
})

const inPlace = (pictures, place) => pictures.filter((p) => p.place === place)

async function startANote(page, title) {
  await toGardens(page)
  await page.getByRole('button', { name: 'New note' }).click()
  await page.locator('#title').waitFor()
  await page.keyboard.type(title)
  await page.waitForTimeout(400)
}

const callsThatWriteToTheAccountRepo = (page) => page.evaluate(() => window.harnessCalls
  .filter((c) => c.path.includes('com.atproto.repo.') && !c.path.includes('listRecords'))
  .map((c) => c.path))

const callsNamingTheProfile = (page) => page.evaluate(() => window.harnessCalls
  .filter((c) => JSON.stringify(c).includes('app.bsky.actor.profile'))
  .map((c) => c.path))

test('with a Bluesky profile picture, it shows in the nav foot at 48 px, on a card at 20 px and in the note header at 24 px', async () => {
  const { page, context } = await open(serverWithAProfilePicture)
  await page.locator('.border-t img.rounded-full').first().waitFor({ timeout: 5000 })
  await startANote(page, 'Moss')

  const inTheNote = await picturesOnScreen(page)
  assert.deepEqual(inPlace(inTheNote, 'note header').map(({ kind, size, alt, decoded }) => ({ kind, size, alt, decoded })), [{ kind: 'image', size: 24, alt: '', decoded: true }])
  assert.deepEqual(inPlace(inTheNote, 'nav foot').map(({ kind, size, alt, decoded }) => ({ kind, size, alt, decoded })), [{ kind: 'image', size: 48, alt: '', decoded: true }])

  await toGardens(page)
  await page.locator('.garden-card img.rounded-full').first().waitFor({ timeout: 5000 })
  const onTheCards = await picturesOnScreen(page)
  const cards = inPlace(onTheCards, 'card')
  assert.ok(cards.length >= 1, 'no card shows a picture')
  for (const card of cards) assert.deepEqual({ kind: card.kind, size: card.size, alt: card.alt, decoded: card.decoded }, { kind: 'image', size: 20, alt: '', decoded: true })
  assert.equal(onTheCards.filter((p) => p.kind === 'icon' && p.place !== 'elsewhere').length, 0, 'the grey icon is still drawn beside an image')
  await context.close()
})

test('without a profile picture, the grey icon stays in the nav foot, on a card and in the note header', async () => {
  const { page, context } = await open()
  await startANote(page, 'Lichen')
  await page.waitForTimeout(500)

  const inTheNote = await picturesOnScreen(page)
  assert.deepEqual(inPlace(inTheNote, 'note header').map(({ kind, size }) => ({ kind, size })), [{ kind: 'icon', size: 24 }])
  assert.deepEqual(inPlace(inTheNote, 'nav foot').map(({ kind, size }) => ({ kind, size })), [{ kind: 'icon', size: 48 }])

  await toGardens(page)
  await page.locator('.garden-card').first().waitFor({ timeout: 5000 })
  const cards = inPlace(await picturesOnScreen(page), 'card')
  assert.ok(cards.length >= 1, 'no card shows a picture or an icon')
  for (const card of cards) assert.deepEqual({ kind: card.kind, size: card.size }, { kind: 'icon', size: 20 })
  await context.close()
})

test('showing the profile picture writes nothing to the account', async () => {
  const { page, context } = await open(serverWithAProfilePicture)
  await page.locator('.border-t img.rounded-full').first().waitFor({ timeout: 5000 })
  await page.waitForTimeout(500)
  assert.deepEqual(await callsThatWriteToTheAccountRepo(page), [])
  assert.deepEqual(await callsNamingTheProfile(page), [])
  await context.close()
})
