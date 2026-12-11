// Garden in a real browser, one test per fault found so far. Each test opens the harness page
// (app/harness/page.harness.tsx: Garden, signed in to a made-up server) in a fresh browser context,
// so every test starts with an empty garden. Run with `npm run test:browser`.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch } from './helpers.mjs'

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

async function open(viewport = { width: 1360, height: 768 }) {
  const context = await browser.newContext({ viewport })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(`${server.url}/harness`)
  await page.getByRole('button', { name: 'New note' }).waitFor()
  return { page, context, errors }
}
const active = (page) => page.evaluate(() => document.activeElement?.id || String(document.activeElement?.className ?? ''))
const body = (page) => page.locator('.ProseMirror')

async function newNote(page, title) {
  await page.getByRole('button', { name: 'New note' }).click()
  await page.locator('#title').waitFor()
  if (title) await page.keyboard.type(title)
}

// Found in a play test, fixed in e707f63: a title typed and never left was lost on reload.
test('a title is saved as it is typed', async () => {
  const { page, context } = await open()
  await newNote(page, 'Moss')
  await page.waitForTimeout(400)
  await page.reload()
  await page.locator('#title').waitFor()
  assert.equal(await page.locator('#title').inputValue(), 'Moss')
  await context.close()
})

// Found in a play test, fixed in e707f63: focus stayed on the button that was pressed.
test('focus follows navigation: the title after New note, the heading after Today', async () => {
  const { page, context } = await open()
  await newNote(page)
  assert.equal(await active(page), 'title')
  await page.keyboard.type('Kept')
  await page.getByRole('button', { name: 'Today' }).click()
  await page.waitForTimeout(100)
  assert.equal(await active(page), 'view-heading')
  await context.close()
})

// Found in a play test, fixed in e707f63: a New note left untouched stayed as an Untitled note.
test('a New note left with no title and no text is not kept', async () => {
  const { page, context } = await open()
  await newNote(page)
  await page.getByRole('button', { name: 'Today' }).click()
  await page.waitForTimeout(300)
  assert.equal(await page.locator('.side-list').getByText('Untitled').count(), 0)
  await context.close()
})

// Found in a play test, fixed in e707f63: at phone width the note list was 65 px tall.
test('at 390 px the drawer shows several notes', async () => {
  const { page, context } = await open({ width: 390, height: 844 })
  for (let i = 0; i < 8; i++) { await newNote(page, `Note ${i}`); await page.waitForTimeout(50) }
  await page.getByRole('button', { name: 'Open sidebar' }).click()
  const drawer = page.getByRole('dialog')
  await drawer.waitFor()
  await page.waitForTimeout(400) // legacy's slide-in takes 300 ms
  const visible = await drawer.locator('.side-link').evaluateAll((els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight }).length)
  assert.ok(visible >= 5, `${visible} notes visible in the drawer`)
  await context.close()
})

// Found in a play test, fixed in e707f63: near the bottom of a phone screen the [[ picker opened
// below the cursor, under the on-screen keyboard.
test('low on a phone screen the [[ picker opens above the cursor', async () => {
  const { page, context } = await open({ width: 390, height: 844 })
  await newNote(page, 'Long')
  await body(page).click()
  for (let i = 0; i < 14; i++) await page.keyboard.press('Enter')
  await page.keyboard.type('[[Fe')
  const picker = page.locator('.link-picker')
  await picker.waitFor()
  const caret = await page.evaluate(() => window.getSelection().getRangeAt(0).getBoundingClientRect().top)
  const box = await picker.boundingBox()
  assert.ok(caret > 844 * 0.55, `the caret is low enough to test (${caret})`)
  assert.ok(box.y + box.height <= caret, `picker bottom ${box.y + box.height} is above the caret at ${caret}`)
  await context.close()
})

// Found in a play test, fixed in e707f63: every toolbar button was a Tab stop (13 of them).
test('the toolbar is one Tab stop', async () => {
  const { page, context } = await open()
  await newNote(page, 'Tabs')
  await page.locator('#tags').focus()
  await page.keyboard.press('Tab')
  assert.match(await active(page), /\btool\b/)
  await page.keyboard.press('Tab')
  assert.match(await active(page), /ProseMirror/)
  await context.close()
})

// Found in a play test, fixed in e707f63: choosing a link before an existing space added a second one.
test('a link chosen before a space adds no second space', async () => {
  const { page, context } = await open()
  await newNote(page, 'Spaces')
  await body(page).click()
  await page.keyboard.type('See later')
  for (let i = 0; i < ' later'.length; i++) await page.keyboard.press('ArrowLeft')
  await page.keyboard.type(' [[Moss')
  await page.locator('.link-picker').waitFor()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(100)
  assert.equal((await body(page).innerText()).trim(), 'See Moss later')
  await context.close()
})

// Found while building (ae4aa81, before its commit): a plain click on a link left the note, so
// a link's words couldn't be edited. Only Ctrl+click (Cmd+click on a Mac) opens the linked note.
test('a plain click on a link stays in the note; Ctrl+click opens the linked note', async () => {
  const { page, context } = await open()
  await newNote(page, 'Source')
  await body(page).click()
  await page.keyboard.type('See [[Target')
  await page.locator('.link-picker').waitFor()
  await page.keyboard.press('Enter')
  const here = page.url()
  const link = page.locator('.ProseMirror a').first()
  await link.click()
  await page.waitForTimeout(200)
  assert.equal(page.url(), here)
  await link.click({ modifiers: ['Control'] })
  await page.waitForTimeout(300)
  assert.notEqual(page.url(), here)
  assert.equal(await page.locator('#title').inputValue(), 'Target')
  await context.close()
})

// Found replaying Publish, fixed in 5bb11c1: the dialog opened with focus on Publish, and links
// to unpublished notes went out with their addresses.
test('Publish opens on Cancel, and by default links to unpublished notes go out as plain text', async () => {
  const { page, context } = await open()
  await newNote(page, 'Lichen')
  await body(page).click()
  await page.keyboard.type('See [[Symbiosis')
  await page.locator('.link-picker').waitFor()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: 'Publish…' }).click()
  await page.getByRole('button', { name: 'Publish', exact: true }).waitFor()
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Cancel')
  await namePublication(page, 'Field notes', 'https://alice.test')
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  const isNote = (c) => c.path.includes('com.atproto.repo.putRecord') && c.body.collection === 'site.standard.document'
  await page.waitForFunction(`window.harnessCalls.some(${isNote})`)
  const put = await page.evaluate(`window.harnessCalls.find(${isNote}).body`)
  const json = JSON.stringify(put.record)
  assert.doesNotMatch(json, /atMention/)
  assert.match(json, /See Symbiosis/)
  await context.close()
})

async function namePublication(page, name, url) {
  await page.getByLabel('Name', { exact: true }).fill(name)
  await page.getByLabel('Web address').fill(url)
}
// Writes to the person's public repo. Saves to their private garden (com.atproto.space.*) are not counted here.
const writes = (page) => page.evaluate(() => window.harnessCalls.filter((c) => c.path.includes('com.atproto.repo.') && !c.path.includes('listRecords')))

// The publishing rule (2026-12-10): the first Publish makes a publication, by the person's own action, and no note
// is published as a bare document. The earlier build offered a web address as a note's site instead.
test('the first Publish names a publication; nothing is written before the click; the note goes out in it', async () => {
  const { page, context } = await open()
  await newNote(page, 'Moss')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Green on the north side.')
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: 'Publish…' }).click()
  const go = page.getByRole('button', { name: 'Publish', exact: true })
  await go.waitFor()
  assert.equal(await page.getByLabel('Web address').count(), 1, 'the only web address asked for is the publication\'s')
  assert.ok(await go.isDisabled(), 'Publish waits for a publication')
  await page.getByLabel('Name', { exact: true }).fill('Mysilience')
  assert.ok(await go.isDisabled(), 'and for its web address')
  await page.getByLabel('Web address').fill('https://example.test/blog')
  assert.ok(await go.isEnabled())
  assert.deepEqual(await writes(page), [], 'nothing is written before the click')
  await go.click()
  await page.getByText('Published in').waitFor()
  const w = await writes(page)
  assert.deepEqual(w.map((c) => c.body.collection), ['site.standard.publication', 'site.standard.document'])
  assert.deepEqual(w[0].body.record, { $type: 'site.standard.publication', name: 'Mysilience', url: 'https://example.test/blog' })
  const pubUri = `at://${w[0].body.repo}/site.standard.publication/${w[0].body.rkey}`
  assert.equal(w[1].body.record.site, pubUri)
  await context.close()
})

test('a later Publish offers the publication already made, and writes only the note', async () => {
  const { page, context } = await open()
  for (const title of ['First', 'Second']) {
    await newNote(page, title)
    await page.keyboard.press('Enter')
    await page.keyboard.type(`${title} words.`)
    await page.waitForTimeout(300)
    await page.getByRole('button', { name: 'Publish…' }).click()
    await page.getByRole('button', { name: 'Publish', exact: true }).waitFor()
    if (title === 'First') await namePublication(page, 'Mysilience', 'https://example.test/blog')
    else assert.ok(await page.getByRole('radio', { name: /Mysilience/ }).isChecked(), 'the publication is chosen')
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await page.getByText('Published in').waitFor()
    await page.getByRole('button', { name: 'Done' }).click()
  }
  const w = await writes(page)
  assert.deepEqual(w.map((c) => c.body.collection), ['site.standard.publication', 'site.standard.document', 'site.standard.document'])
  assert.equal(w[2].body.record.site, w[1].body.record.site)
  await context.close()
})

test('a note an earlier build published as a bare document goes into a publication when published again', async () => {
  const { page, context } = await open()
  await newNote(page, 'Fern')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Fronds.')
  await page.waitForTimeout(400)
  const rkey = page.url().split('/').pop()
  // Mark it as the earlier build left it: published, with a web address as its site, in the browser and in the
  // public repo, where a second browser reads published state from.
  await page.evaluate((rkey) => {
    const uri = `at://did:plc:harnessharnessharnessxx/site.standard.document/${rkey}`
    window.harnessRepo.set(uri, { uri, value: { $type: 'site.standard.document', site: 'https://alice.test', path: `/${rkey}`, title: 'Fern', publishedAt: new Date().toISOString() } })
    window.harnessKeep()
  }, rkey)
  await page.evaluate((rkey) => new Promise((done, fail) => {
    const req = indexedDB.open('mysilio-garden')
    req.onerror = fail
    req.onsuccess = () => {
      const store = req.result.transaction('notes', 'readwrite').objectStore('notes')
      const key = `did:plc:harnessharnessharnessxx/${rkey}`
      store.get(key).onsuccess = (e) => {
        const n = e.target.result
        store.put({ ...n, publishedAt: n.updatedAt, publishedSite: 'https://alice.test', publishedUpdatedAt: n.updatedAt }).onsuccess = done
      }
    }
  }), rkey)
  await page.reload()
  await page.getByRole('button', { name: 'Publish again' }).click()
  const go = page.getByRole('button', { name: 'Publish', exact: true })
  await go.waitFor()
  assert.ok(await go.isDisabled(), 'it waits for a publication, not the old web address')
  await namePublication(page, 'Mysilience', 'https://example.test/blog')
  await go.click()
  await page.getByText('Published in').waitFor()
  const w = await writes(page)
  assert.deepEqual(w.map((c) => c.body.collection), ['site.standard.publication', 'site.standard.document'])
  assert.match(w[1].body.record.site, /^at:\/\/.+\/site\.standard\.publication\//)
  assert.equal(w[1].body.rkey, rkey, 'the same record, now in the publication')
  await context.close()
})

// Found checking the publication form on the rig: the taller Publish dialog ran off short screens, its top
// out of reach (231 px above the screen at 320 x 700).
test('on a short screen the Publish dialog fits, and scrolls inside to its Publish button', async () => {
  for (const viewport of [{ width: 320, height: 700 }, { width: 890, height: 626 }]) {
    const { page, context } = await open(viewport)
    await newNote(page, 'Lichen')
    await page.keyboard.press('Enter')
    await page.keyboard.type('See [[Symbiosis')
    await page.locator('.link-picker').waitFor()
    await page.keyboard.press('Enter')
    await page.waitForTimeout(300)
    await page.getByRole('button', { name: 'Publish…' }).click()
    await page.getByRole('button', { name: 'Publish', exact: true }).waitFor()
    const box = await page.locator('.dialog').boundingBox()
    assert.ok(box.y >= 0 && box.y + box.height <= viewport.height, `dialog runs ${Math.round(box.y)} to ${Math.round(box.y + box.height)} on a ${viewport.height} px screen`)
    await page.getByLabel('Name', { exact: true }).fill('Field notes')
    await page.getByLabel('Web address').fill('https://alice.test')
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await page.getByText('Published in').waitFor()
    await context.close()
  }
})

// The left nav (2026-12-10): Gardens, Publications and Automations. Publications holds each publication and
// its notes; Automations shows the site flow each publication will set up, and runs nothing.
const section = (page, name) => page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name, exact: true })

test('the left nav has Garden, Publications and Automations, and each opens with focus on its heading', async () => {
  const { page, context } = await open()
  for (const [name, heading] of [['Publications', 'Publications'], ['Automations', 'Automations'], ['Gardens', 'Your garden']]) {
    await section(page, name).click()
    await page.waitForTimeout(100)
    assert.equal(await section(page, name).getAttribute('aria-current'), 'page')
    assert.equal(await active(page), 'view-heading')
    assert.equal(await page.locator('#view-heading').innerText(), heading)
  }
  await context.close()
})

test('Publications lists a publication made by Publish, with its note; Automations shows its flow, not running, and writes nothing', async () => {
  const { page, context } = await open()
  await newNote(page, 'Moss')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Green.')
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: 'Publish…' }).click()
  await namePublication(page, 'Mysilience', 'https://example.test/blog')
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await page.getByText('Published in').waitFor()
  await page.getByRole('button', { name: 'Done' }).click()
  const before = (await writes(page)).length
  await section(page, 'Publications').click()
  await page.getByRole('button', { name: 'Mysilience' }).first().click()
  await page.waitForTimeout(200)
  assert.equal(await page.locator('#view-heading').innerText(), 'Mysilience')
  assert.match(await page.locator('main').innerText(), /https:\/\/example\.test\/blog[\s\S]*Notes in it[\s\S]*Moss[\s\S]*Its site[\s\S]*A site at https:\/\/example\.test\/blog can show the notes in/)
  await section(page, 'Automations').click()
  await page.waitForTimeout(200)
  const flows = page.locator('.flow-list li')
  assert.equal(await flows.count(), 1)
  assert.match(await flows.first().innerText(), /Publish the site for Mysilience[\s\S]*Not running/)
  assert.equal((await writes(page)).length, before, 'visiting Publications and Automations writes nothing')
  await context.close()
})

test('a publication made or edited in Publications is written only on Create or Save, under the same key when edited', async () => {
  const { page, context } = await open()
  await section(page, 'Publications').click()
  await page.getByRole('button', { name: 'New publication' }).click()
  const create = page.getByRole('button', { name: 'Create' })
  assert.ok(await create.isDisabled())
  await page.getByLabel('Name', { exact: true }).fill('Field notes')
  await page.getByLabel('Web address').fill('https://alice.test')
  assert.deepEqual(await writes(page), [], 'nothing is written before Create')
  await create.click()
  await page.waitForFunction(() => document.getElementById('view-heading')?.textContent === 'Field notes')
  let w = await writes(page)
  assert.deepEqual(w.map((c) => c.body.collection), ['site.standard.publication'])
  const rkey = w[0].body.rkey
  await page.getByRole('button', { name: 'Edit name, address or description' }).click()
  await page.getByLabel('Description, if you like').fill('What grows on the fence.')
  assert.equal((await writes(page)).length, 1, 'nothing is written before Save')
  await page.getByRole('button', { name: 'Save' }).click()
  await page.getByText('What grows on the fence.').waitFor()
  w = await writes(page)
  assert.equal(w.length, 2)
  assert.equal(w[1].body.rkey, rkey)
  assert.deepEqual(w[1].body.record, { $type: 'site.standard.publication', name: 'Field notes', url: 'https://alice.test', description: 'What grows on the fence.' })
  await context.close()
})

test('the three sections fit and work at the five sizes, through the drawer', async () => {
  for (const viewport of [{ width: 320, height: 700 }, { width: 390, height: 844 }, { width: 466, height: 678 }, { width: 626, height: 890 }, { width: 890, height: 626 }]) {
    const { page, context } = await open(viewport)
    for (const name of ['Gardens', 'Publications', 'Automations']) {
      if (!(await page.getByRole('dialog').isVisible().catch(() => false))) { await page.getByRole('button', { name: 'Open sidebar' }).click(); await page.waitForTimeout(400) } // legacy's slide-in takes 300 ms
      const item = page.getByRole('dialog').getByRole('navigation', { name: 'Sections' }).getByRole('button', { name, exact: true })
      const b = await item.boundingBox()
      assert.ok(b.x >= 0 && b.x + b.width <= viewport.width && b.height <= 48, `${name} at ${viewport.width}: ${JSON.stringify(b)}`)
      await item.click()
      await page.waitForTimeout(400) // the drawer closes after a pick, sliding out over 300 ms
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), viewport.width)
    }
    await context.close()
  }
})

// The mobile UI (2026-12-10): on the open iPhone Duo held upright (about 626 px wide) the note list stays
// beside the note; below 600 px the two stack.
test("from 1024 px the sidebar sits beside the page, as legacy's lg; below, it's a drawer opened from the header", async () => {
  for (const [width, height, beside] of [[1360, 768, true], [1024, 768, true], [1023, 768, false], [890, 626, false], [626, 890, false], [320, 700, false]]) {
    const { page, context } = await open({ width, height })
    const sideShown = await page.locator('.garden-side').isVisible()
    assert.equal(sideShown, beside, `at ${width} the sidebar is ${sideShown ? 'shown' : 'hidden'}`)
    assert.equal(await page.getByRole('button', { name: 'Open sidebar' }).isVisible(), !beside, `at ${width} the menu button`)
    if (beside) {
      const side = await page.locator('.garden-side').boundingBox()
      const main = await page.locator('.garden-main').boundingBox()
      assert.ok(side.x + side.width <= main.x + 1, `at ${width}: side ${JSON.stringify(side)}, main ${JSON.stringify(main)}`)
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    await context.close()
  }
})

// Found checking for the iPhone Duo, fixed in f6d098e: at 320 px the handle wrapped mid-word and
// Sign out broke onto two lines.
// Legacy's GardenHeader stacks below sm (640 px): the title row with the menu button, then search and New.
// From 640 px it's one row, and the menu button stays up to lg (1024 px), where the sidebar appears.
// Measured in the old app: its search is 274 px wide at any width, so below 390 px New runs past the
// right edge (at 320 it spans 298 to 382). Whether to keep that is a question for a decision; until
// then the narrow widths are a todo and the code is the old app's.
test("the header stacks below 640 px as legacy's GardenHeader does, one row from 640", async () => {
  for (const [width, height, rows] of [[390, 844, 2], [639, 800, 2], [640, 800, 1], [890, 626, 1], [1360, 768, 1]]) {
    const { page, context } = await open({ width, height })
    const bar = await page.locator('.garden-bar').boundingBox()
    const names = width < 1024 ? ['Open sidebar', 'New note'] : ['New note']
    for (const name of names) {
      const b = await page.getByRole('button', { name }).boundingBox()
      assert.ok(b.x >= 0 && b.x + b.width <= width && b.y >= bar.y && b.y + b.height <= bar.y + bar.height + 1, `${name} at ${width}: ${JSON.stringify(b)}`)
    }
    const search = await page.locator('.garden-bar input').first().boundingBox()
    const title = await page.locator('.garden-bar .text-4xl').first().boundingBox()
    const stacked = search.y >= title.y + title.height - 1
    assert.equal(stacked ? 2 : 1, rows, `at ${width} the header has ${stacked ? 2 : 1} rows`)
    // The old app's bar: 136 px stacked; on one row 72 to 112, as the title takes one line or two (measured).
    assert.ok(bar.height <= (rows === 2 ? 136 : 112), `at ${width} the header is ${bar.height} px tall`)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    await context.close()
  }
})

test('below 390 px New stays inside the screen', { todo: 'the old app lets it run off the edge; waits on a decision' }, async () => {
  for (const width of [320, 360]) {
    const { page, context } = await open({ width, height: 700 })
    const b = await page.getByRole('button', { name: 'New note' }).boundingBox()
    assert.ok(b.x + b.width <= width, `New at ${width} ends at ${b.x + b.width}`)
    await context.close()
  }
})

// Found checking for the iPhone Duo, fixed in f6d098e: Enter in a title left focus nowhere, so
// the words typed next were lost.
test('Enter in a title moves into the text, and the words typed next are kept', async () => {
  const { page, context } = await open()
  await newNote(page, 'Moss')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Body words here.')
  await page.waitForTimeout(600)
  await page.reload()
  await page.locator('#title').waitFor()
  assert.equal(await page.locator('#title').inputValue(), 'Moss')
  assert.equal((await body(page).innerText()).trim(), 'Body words here.')
  await context.close()
})

// Found in a play test of 48afdef at 320 x 700: the Publish dialog opened scrolled, because focus started on
// Cancel at the bottom, so its heading was half hidden above the top edge.
test('at 320 x 700 the Publish dialog opens at its top, heading in view, with Cancel focused', async () => {
  const { page, context } = await open({ width: 320, height: 700 })
  await newNote(page, 'Lichen')
  await page.keyboard.press('Enter')
  await page.keyboard.type('See [[Symbiosis')
  await page.locator('.link-picker').waitFor()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: 'Publish…' }).click()
  await page.getByRole('button', { name: 'Publish', exact: true }).waitFor()
  await page.waitForTimeout(300)
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Cancel')
  assert.equal(await page.locator('.dialog').evaluate((d) => d.scrollTop), 0, 'the dialog is scrolled')
  const dialog = await page.locator('.dialog').boundingBox()
  const heading = await page.locator('#pub-title').boundingBox()
  assert.ok(heading.y >= dialog.y, `heading top ${Math.round(heading.y)} is above the dialog's top ${Math.round(dialog.y)}`)
  await context.close()
})

// Found in a play test of 48afdef: the dialog after Unpublish was headed "Publish" above "Removed from your account."
test('after Unpublish the dialog is headed Unpublish', async () => {
  const { page, context } = await open()
  page.on('dialog', (d) => d.accept())
  await newNote(page, 'Moss')
  await page.keyboard.press('Enter')
  await page.keyboard.type('On the oak.')
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: 'Publish…' }).click()
  await namePublication(page, 'Field notes', 'https://alice.test')
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await page.getByText('Published in').waitFor()
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'Unpublish' }).click()
  await page.getByText('Removed from your account').waitFor()
  const heading = (await page.locator('#pub-title').innerText()).trim()
  assert.match(heading, /^Unpublish/, `the heading reads "${heading}"`)
  await context.close()
})

// Found in a play test of 48afdef at 320 px: the handle is cut to a few letters and nothing showed the rest.
test('the handle in the header carries its full text as a title', async () => {
  const { page, context } = await open({ width: 320, height: 700 })
  assert.equal(await page.locator('.garden-who').getAttribute('title'), '@alice.test')
  await context.close()
})

// A reader's link must keep working: a post's address is made from its title at its first publish and kept
// when the note is renamed and published again.
test("a post's address comes from its title at first publish and stays the same after a rename", async () => {
  const { page, context } = await open()
  await newNote(page, 'Moss on the Oak')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Green on the north side.')
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: 'Publish…' }).click()
  await namePublication(page, 'Field notes', 'https://alice.test')
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await page.getByText('Published in').waitFor()
  await page.getByRole('button', { name: 'Done' }).click()
  const docPuts = () => page.evaluate(() => window.harnessCalls.filter((c) => c.path.includes('com.atproto.repo.putRecord') && c.body.collection === 'site.standard.document').map((c) => c.body.record.path))
  assert.deepEqual(await docPuts(), ['/moss-on-the-oak'])
  await page.locator('#title').fill('Moss')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: 'Publish again' }).click()
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await page.getByText('Published in').waitFor()
  assert.deepEqual(await docPuts(), ['/moss-on-the-oak', '/moss-on-the-oak'])
  await context.close()
})

// The default garden: a private space made at first sign-in, which holds every note, so the notes follow the
// person to another browser and nothing is lost when two browsers edit the same note.
const MAIN = 'at:space/did:plc:harnessharnessharnessxx/garden.mysilio.space.garden/main'
const COMPOST = 'at:space/did:plc:harnessharnessharnessxx/garden.mysilio.space.garden/compost'
const inSpace = (page, space) => page.evaluate((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].map((r) => ({ rkey: r.rkey, collection: r.collection, title: r.value?.title, site: r.value?.site })), space)
const creates = (page) => page.evaluate(() => window.harnessCalls.filter((c) => c.path.includes('space.createSpace')).length)
// Forget everything this browser keeps for Garden, as a second browser would start, but keep the made-up server.
async function asSecondBrowser(page) {
  await page.evaluate(async () => {
    const keepServer = sessionStorage.getItem('harness:server')
    localStorage.clear(); sessionStorage.clear()
    if (keepServer) sessionStorage.setItem('harness:server', keepServer)
    for (const db of (await indexedDB.databases?.()) ?? []) if (db.name) indexedDB.deleteDatabase(db.name)
  })
  await page.reload()
  await page.getByRole('button', { name: 'New note' }).waitFor()
}

test('the private garden is made at first sign-in, once', async () => {
  const { page, context } = await open()
  await page.waitForTimeout(1500)
  assert.ok(await page.evaluate((s) => window.harnessSpaces.has(s), MAIN), 'no garden after sign-in, before any note is written')
  assert.equal(await creates(page), 1)
  await page.reload()
  await page.getByRole('button', { name: 'New note' }).waitFor()
  await page.waitForTimeout(500)
  assert.equal(await page.evaluate(() => window.harnessCalls.filter((c) => c.path.includes('space.createSpace')).length), 0, 'a reload made the garden again')
  await context.close()
})

test('a note goes into the private garden as a draft whose site is the garden, once however often the page reloads', async () => {
  const { page, context } = await open()
  await newNote(page, 'Moss')
  await page.keyboard.press('Enter')
  await page.keyboard.type('On the north side.')
  await page.waitForFunction((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].some((r) => r.value?.title === 'Moss'), MAIN, { timeout: 5000 })
  for (let i = 0; i < 2; i++) { await page.reload(); await page.getByRole('button', { name: 'New note' }).waitFor(); await page.waitForTimeout(400) }
  const moss = (await inSpace(page, MAIN)).filter((r) => r.title === 'Moss')
  assert.equal(moss.length, 1, `${moss.length} copies of Moss in the garden`)
  assert.equal(moss[0].collection, 'site.standard.document')
  assert.equal(moss[0].site, MAIN)
  assert.equal((await page.evaluate(() => window.harnessCalls.filter((c) => c.path.includes('com.atproto.repo.putRecord')).length)), 0, 'a draft was written to the public repo')
  await context.close()
})

test('another browser signed in as the same person sees the same notes', async () => {
  const { page, context } = await open()
  await newNote(page, 'Fern')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Fronds unrolling.')
  await page.waitForFunction((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].some((r) => r.value?.title === 'Fern'), MAIN, { timeout: 5000 })
  await asSecondBrowser(page)
  const nav = page.getByRole('navigation', { name: 'Notes' })
  await nav.getByRole('button', { name: /^Fern/ }).waitFor({ timeout: 5000 })
  await nav.getByRole('button', { name: /^Fern/ }).click()
  assert.match(await body(page).innerText(), /Fronds unrolling\./)
  await context.close()
})

test('a note moved to the compost leaves the garden for the compost space', async () => {
  const { page, context } = await open()
  page.on('dialog', (d) => d.accept())
  await newNote(page, 'Lichen')
  await page.keyboard.press('Enter')
  await page.keyboard.type('A partnership.')
  await page.waitForFunction((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].some((r) => r.value?.title === 'Lichen'), MAIN, { timeout: 5000 })
  await page.getByRole('button', { name: 'Move to compost' }).click()
  await page.waitForFunction((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].some((r) => r.value?.title === 'Lichen'), COMPOST, { timeout: 5000 })
  assert.ok(!(await inSpace(page, MAIN)).some((r) => r.title === 'Lichen'), 'Lichen is still in the garden')
  await context.close()
})

test('the sidebar says notes live in the private garden, not only in this browser', async () => {
  const { page, context } = await open()
  const side = await page.locator('.side-note').first().innerText()
  assert.match(side, /private garden/)
  assert.doesNotMatch(side, /kept in this browser only/)
  await context.close()
})

// When another browser has changed a note since this browser last read it, this browser's save must not
// overwrite it: the other version stays as the note, this browser's goes beside it as a copy, and Garden says so.
test("an edit made elsewhere isn't overwritten: both versions are kept, and Garden says so", async () => {
  const { page, context } = await open()
  await newNote(page, 'Oak')
  await page.keyboard.press('Enter')
  await page.keyboard.type('First words.')
  await page.waitForFunction((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].some((r) => r.value?.title === 'Oak'), MAIN, { timeout: 5000 })
  // Another browser changes the note on the server.
  await page.evaluate((s) => {
    const space = window.harnessSpaces.get(s)
    const rec = [...space.values()].find((r) => r.value?.title === 'Oak')
    const value = JSON.parse(JSON.stringify(rec.value))
    value.content.pages[0].blocks[0].block.plaintext = 'Words from the other browser.'
    value.textContent = 'Words from the other browser.'
    value.updatedAt = new Date(Date.now() + 1000).toISOString()
    space.set(rec.rkey, { ...rec, value })
    window.harnessKeep()
  }, MAIN)
  // This browser, not having reloaded, edits the same note.
  await body(page).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' More from this browser.')
  await page.waitForTimeout(1500)
  const titles = (await inSpace(page, MAIN)).map((r) => r.title)
  assert.ok(titles.includes('Oak'), 'the other version is gone')
  assert.ok(titles.includes("Oak (this browser's version)"), `no copy of this browser's version; titles: ${titles.join(', ')}`)
  assert.match(await page.locator('body').innerText(), /this browser's version/)
  await context.close()
})

const oakText = (page) => page.evaluate((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].find((r) => r.value?.title === 'Oak')?.value?.textContent ?? '', MAIN)
async function oakInGarden(page) {
  const { page: p, context } = await open()
  await newNote(p, 'Oak')
  await p.keyboard.press('Enter')
  await p.keyboard.type('First words.')
  await p.waitForFunction((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].some((r) => r.value?.title === 'Oak'), MAIN, { timeout: 5000 })
  return { page: p, context }
}

test('an edit made offline says Offline, then reaches the garden when the browser is back online, with no click', async () => {
  const { page, context } = await oakInGarden()
  await page.evaluate(() => window.harnessOffline(true))
  await body(page).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' Written offline.')
  await page.waitForTimeout(1800)
  assert.match(await page.locator('.sync-line').innerText(), /Offline/)
  assert.doesNotMatch(await oakText(page), /Written offline/, 'the garden got the edit while offline')
  await page.evaluate(() => window.harnessOffline(false))
  await page.waitForFunction((s) => /Written offline/.test([...(window.harnessSpaces.get(s)?.values() ?? [])].find((r) => r.value?.title === 'Oak')?.value?.textContent ?? ''), MAIN, { timeout: 5000 })
  await page.getByText('Saved to your garden.').waitFor({ timeout: 5000 })
  await context.close()
})

test('an edit made offline is still there after a reload', async () => {
  const { page, context } = await oakInGarden()
  await page.evaluate(() => window.harnessOffline(true))
  await body(page).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' Written offline.')
  await page.waitForTimeout(1800)
  await page.reload()
  await page.getByRole('button', { name: 'New note' }).waitFor()
  await page.getByRole('navigation', { name: 'Notes' }).getByRole('button', { name: /^Oak/ }).click()
  assert.match(await body(page).innerText(), /First words\. Written offline\./)
  await context.close()
})

// Change a note on the made-up server as another browser would.
async function editElsewhere(page, title, words) {
  await page.evaluate(({ s, title, words }) => {
    const space = window.harnessSpaces.get(s)
    const rec = [...space.values()].find((r) => r.value?.title === title)
    const value = JSON.parse(JSON.stringify(rec.value))
    value.content.pages[0].blocks[0].block.plaintext = words
    value.textContent = words
    value.updatedAt = new Date(Date.now() + 1000).toISOString()
    space.set(rec.rkey, { ...rec, value })
    window.harnessKeep()
  }, { s: MAIN, title, words })
}
const garden = (page) => page.evaluate((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].map((r) => ({ title: r.value?.title, text: r.value?.textContent })), MAIN)

// Found in a play test of 5201c5c: after a clash the open editor kept showing this browser's words, so the next
// keystroke would have saved them over the other browser's version.
test("after a clash the open note shows the other browser's words, and typing on doesn't overwrite them", async () => {
  const { page, context } = await open()
  await newNote(page, 'Oak')
  await page.keyboard.press('Enter')
  await page.keyboard.type('First words.')
  await page.waitForFunction((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].some((r) => r.value?.title === 'Oak'), MAIN, { timeout: 5000 })
  await editElsewhere(page, 'Oak', 'Words from the other browser.')
  await body(page).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' More from this browser.')
  await page.getByText("this browser's version").first().waitFor({ timeout: 5000 })
  await page.waitForTimeout(500)
  assert.equal((await body(page).innerText()).trim(), 'Words from the other browser.')
  await body(page).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' And a little more.')
  await page.waitForTimeout(1500)
  const oak = (await garden(page)).filter((n) => n.title === 'Oak')
  assert.equal(oak.length, 1)
  assert.match(oak[0].text ?? '', /^Words from the other browser\./, `the other browser's words were overwritten: ${oak[0].text}`)
  await context.close()
})

// A second clash on the same note must not make two copies with one title.
test("two clashes on one note make two numbered copies of this browser's version", async () => {
  const { page, context } = await open()
  await newNote(page, 'Elm')
  await page.keyboard.press('Enter')
  await page.keyboard.type('One.')
  await page.waitForFunction((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].some((r) => r.value?.title === 'Elm'), MAIN, { timeout: 5000 })
  for (const [other, mine] of [['Other A.', ' Mine A.'], ['Other B.', ' Mine B.']]) {
    await editElsewhere(page, 'Elm', other)
    await page.getByRole('navigation', { name: 'Notes' }).getByRole('button', { name: /^Elm$/ }).click()
    await body(page).click()
    await page.keyboard.press('End')
    await page.keyboard.type(mine)
    await page.waitForTimeout(1500)
  }
  const titles = (await garden(page)).map((n) => n.title).filter((t) => t?.startsWith('Elm')).sort()
  assert.deepEqual(titles, ['Elm', "Elm (this browser's version 2)", "Elm (this browser's version)"])
  await context.close()
})

// A server without the space calls at all answers them 404. Garden then keeps notes in the browser, says so,
// stops calling, and remembers it for this browser. The harness's "?spaces=404" makes every space call 404.
test('when the space calls answer 404, notes stay in the browser, Garden says so and stops calling', async () => {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  const page = await context.newPage()
  await page.goto(`${server.url}/harness?spaces=404`)
  await page.getByRole('button', { name: 'New note' }).waitFor()
  await page.getByText("Your server doesn't offer private gardens yet").waitFor({ timeout: 5000 })
  assert.match(await page.locator('.side-note').first().innerText(), /Notes are kept in this browser/)
  const spaceCalls = () => page.evaluate(() => window.harnessCalls.filter((c) => c.path.includes('com.atproto.space.')).length)
  const before = await spaceCalls()
  await newNote(page, 'Moss')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Kept here.')
  await page.waitForTimeout(1500)
  assert.equal(await spaceCalls(), before, 'Garden kept calling a server without spaces')
  assert.equal(await page.evaluate(() => localStorage.getItem('garden:server-without-spaces')), '1')
  await page.reload()
  await page.getByRole('navigation', { name: 'Notes' }).getByRole('button', { name: /^Moss/ }).waitFor({ timeout: 5000 })
  await context.close()
})

// Notes kept in the browser from before the garden stay there until the person moves them: nothing is copied to
// their server without their click.
test('a note from before the garden stays in the browser until the person presses Move', async () => {
  const { page, context } = await open()
  await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('mysilio-garden', 1)
    req.onsuccess = () => {
      const did = 'did:plc:harnessharnessharnessxx', rkey = '3oldoldoldold', now = '2026-12-01T10:00:00.000Z'
      const t = req.result.transaction('notes', 'readwrite')
      t.objectStore('notes').put({ key: `${did}/${rkey}`, did, rkey, title: 'Old note', tags: [], createdAt: now, updatedAt: now,
        content: { $type: 'pub.leaflet.content', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [
          { $type: 'pub.leaflet.pages.linearDocument#block', block: { $type: 'pub.leaflet.blocks.text', plaintext: 'Written before the garden.' } }] }] } })
      t.oncomplete = () => resolve(); t.onerror = () => reject(t.error)
    }
    req.onerror = () => reject(req.error)
  }))
  await page.reload()
  await page.getByRole('button', { name: 'New note' }).waitFor()
  await page.getByText('1 note is kept only in this browser').waitFor({ timeout: 5000 })
  await page.getByRole('navigation', { name: 'Notes' }).getByRole('button', { name: /^Old note/ }).waitFor()
  await page.waitForTimeout(1000)
  const inGarden = () => page.evaluate((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].some((r) => r.value?.title === 'Old note'), MAIN)
  assert.equal(await inGarden(), false, 'the old note was copied to the garden before the click')
  await page.getByRole('button', { name: 'Move it to your garden' }).click()
  await page.waitForFunction((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].some((r) => r.value?.title === 'Old note'), MAIN, { timeout: 5000 })
  await page.reload()
  await page.getByRole('button', { name: 'New note' }).waitFor()
  await page.waitForTimeout(800)
  assert.equal(await page.getByText('kept only in this browser').count(), 0, 'the line came back after the move')
  await context.close()
})

// Editing a note held from before the garden doesn't move it: only the person's click does.
test('editing a note from before the garden keeps it in the browser until Move', async () => {
  const { page, context } = await open()
  await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('mysilio-garden', 1)
    req.onsuccess = () => {
      const did = 'did:plc:harnessharnessharnessxx', rkey = '3heldheldheld', now = '2026-12-01T10:00:00.000Z'
      const t = req.result.transaction('notes', 'readwrite')
      t.objectStore('notes').put({ key: `${did}/${rkey}`, did, rkey, title: 'Held note', tags: [], createdAt: now, updatedAt: now,
        content: { $type: 'pub.leaflet.content', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [
          { $type: 'pub.leaflet.pages.linearDocument#block', block: { $type: 'pub.leaflet.blocks.text', plaintext: 'Written before the garden.' } }] }] } })
      t.oncomplete = () => resolve(); t.onerror = () => reject(t.error)
    }
    req.onerror = () => reject(req.error)
  }))
  await page.reload()
  await page.getByRole('button', { name: 'New note' }).waitFor()
  await page.getByText('1 note is kept only in this browser').waitFor({ timeout: 5000 })
  await page.getByRole('navigation', { name: 'Notes' }).getByRole('button', { name: /^Held note/ }).click()
  await body(page).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' Edited while held.')
  await page.waitForTimeout(1500)
  const titles = await page.evaluate((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].map((r) => r.value?.title), MAIN)
  assert.ok(!titles.includes('Held note'), 'editing a held note copied it to the garden')
  await context.close()
})

// The sites live in their own repos, and Garden assumes nothing about what builds them: no screen says Garden builds
// or will build a site.
test('Publications and Automations say the site lives in its own repo, and nothing says Garden builds one', async () => {
  const { page, context } = await open()
  await newNote(page, 'Moss')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Green.')
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: 'Publish…' }).click()
  await namePublication(page, 'Field notes', 'https://example.test/blog')
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await page.getByText('Published in').waitFor()
  await page.getByRole('button', { name: 'Done' }).click()
  const builds = /Garden (builds|will build)|builds and publishes it|Builds the site/i
  await section(page, 'Publications').click()
  await page.locator('main').getByRole('button', { name: 'Field notes' }).first().click()
  await page.waitForTimeout(300)
  const pub = await page.locator('main').innerText()
  assert.match(pub, /A site at https:\/\/example\.test\/blog can show the notes in Field notes\. Garden publishes them to your account; the site itself lives in its own repo\./)
  assert.doesNotMatch(pub, builds)
  await section(page, 'Automations').click()
  await page.waitForTimeout(300)
  const auto = await page.locator('main').innerText()
  assert.match(auto, /Flows you set up will show here\. None is set up yet, and nothing here runs\./)
  assert.match(auto, /Not set up\. A site's own repo can publish it when its design changes\./)
  assert.doesNotMatch(auto, builds)
  await context.close()
})

// Found in a play test of aa1a340: below 1024 px, choosing a note, Today or the compost in the sidebar drawer left
// the drawer open over the page; only the three sections closed it.
test('below 1024 px any choice in the drawer closes it: a note, Today, the compost', async () => {
  const { page, context } = await open({ width: 390, height: 844 })
  await newNote(page, 'Moss')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Green.')
  await page.waitForTimeout(300)
  for (const name of [/^Moss/, /^Today$/, /^Compost/]) {
    await page.getByRole('button', { name: 'Open sidebar' }).click()
    await page.waitForTimeout(400)
    await page.getByRole('dialog').getByRole('button', { name }).first().click()
    await page.waitForTimeout(500)
    assert.equal(await page.getByRole('dialog').isVisible().catch(() => false), false, `the drawer stayed open after choosing ${name}`)
  }
  await context.close()
})
