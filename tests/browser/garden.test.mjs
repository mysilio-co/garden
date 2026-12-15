import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { serve, launch, toGardens, openPublish, ready, solidColourPng } from './helpers.mjs'

let server, browser
before(async () => { server = await serve(); browser = await launch() })
after(async () => { await browser?.close(); server?.close() })

async function open(viewport = { width: 1360, height: 768 }) {
  const context = await browser.newContext({ viewport })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(`${server.url}/harness`)
  await ready(page)
  return { page, context, errors }
}
async function openTheGardensPage(page) {
  const entry = page.getByRole('navigation', { name: 'Sections' }).first().getByRole('button', { name: 'Personal', exact: true })
  const drawerButton = page.getByRole('button', { name: 'Open sidebar' }).filter({ visible: true }).first()
  await Promise.race([
    entry.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {}),
    drawerButton.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {}),
  ])
  if (await entry.isVisible().catch(() => false)) await entry.click()
  else {
    await page.getByRole('button', { name: 'Open sidebar' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Personal', exact: true }).click()
  }
  await page.waitForTimeout(300)
}

async function noteCard(page, title) {
  await openTheGardensPage(page)
  const card = page.locator('h3', { hasText: title }).first()
  await card.waitFor({ timeout: 5000 })
  return card
}

async function openNoteFromItsCard(page, title) {
  await (await noteCard(page, title)).click()
  await page.locator('#title').waitFor()
}
const active = (page) => page.evaluate(() => document.activeElement?.id || String(document.activeElement?.className ?? ''))
const body = (page) => page.locator('.ProseMirror')

async function newNote(page, title) {
  await toGardens(page); await page.getByRole('button', { name: 'New note' }).click()
  await page.locator('#title').waitFor()
  if (title) await page.keyboard.type(title)
}

test('a title is saved as it is typed', async () => {
  const { page, context } = await open()
  await newNote(page, 'Moss')
  await page.waitForTimeout(400)
  await page.reload()
  await page.locator('#title').waitFor()
  assert.equal(await page.locator('#title').inputValue(), 'Moss')
  await context.close()
})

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

test('a New note left with no title and no text is not kept', async () => {
  const { page, context } = await open()
  await newNote(page)
  await page.getByRole('button', { name: 'Today' }).click()
  await page.waitForTimeout(300)
  await toGardens(page)
  assert.equal(await page.locator('h3', { hasText: /^Untitled$/ }).count(), 0)
  await context.close()
})

test('at 390 px the drawer shows every garden entry within the screen', async () => {
  const { page, context } = await open({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Open sidebar' }).click()
  const drawer = page.getByRole('dialog')
  await drawer.waitFor()
  await page.waitForTimeout(400)
  for (const name of [/^Personal$/, /^Compost/]) {
    const entry = await drawer.getByRole('button', { name }).first().boundingBox()
    assert.ok(entry && entry.y >= 0 && entry.y + entry.height <= 844 && entry.x + entry.width <= 390, `${name} is not within the screen`)
  }
  await context.close()
})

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

test('Publish opens on Cancel, and by default links to unpublished notes go out as plain text', async () => {
  const { page, context } = await open()
  await newNote(page, 'Lichen')
  await body(page).click()
  await page.keyboard.type('See [[Symbiosis')
  await page.locator('.link-picker').waitFor()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  await openPublish(page, 'A publication…')
  await page.locator('.dialog').getByRole('button', { name: 'Publish', exact: true }).waitFor()
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Cancel')
  await namePublication(page, 'Field notes', 'https://alice.test')
  await page.locator('.dialog').getByRole('button', { name: 'Publish', exact: true }).click()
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
const writes = (page) => page.evaluate(() => window.harnessCalls.filter((c) => c.path.includes('com.atproto.repo.') && !c.path.includes('listRecords')))

test('the first Publish names a publication; nothing is written before the click; the note goes out in it', async () => {
  const { page, context } = await open()
  await newNote(page, 'Moss')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Green on the north side.')
  await page.waitForTimeout(300)
  await openPublish(page, 'A publication…')
  const go = page.locator('.dialog').getByRole('button', { name: 'Publish', exact: true })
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
    await openPublish(page, 'A publication…')
    await page.locator('.dialog').getByRole('button', { name: 'Publish', exact: true }).waitFor()
    if (title === 'First') await namePublication(page, 'Mysilience', 'https://example.test/blog')
    else assert.ok(await page.getByRole('radio', { name: /Mysilience/ }).isChecked(), 'the publication is chosen')
    await page.locator('.dialog').getByRole('button', { name: 'Publish', exact: true }).click()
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
  await openPublish(page, 'Publish again…')
  const go = page.locator('.dialog').getByRole('button', { name: 'Publish', exact: true })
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

test('on a short screen the Publish dialog fits, and scrolls inside to its Publish button', async () => {
  for (const viewport of [{ width: 320, height: 700 }, { width: 890, height: 626 }]) {
    const { page, context } = await open(viewport)
    await newNote(page, 'Lichen')
    await page.keyboard.press('Enter')
    await page.keyboard.type('See [[Symbiosis')
    await page.locator('.link-picker').waitFor()
    await page.keyboard.press('Enter')
    await page.waitForTimeout(300)
    await openPublish(page, 'A publication…')
    await page.locator('.dialog').getByRole('button', { name: 'Publish', exact: true }).waitFor()
    const box = await page.locator('.dialog').boundingBox()
    assert.ok(box.y >= 0 && box.y + box.height <= viewport.height, `dialog runs ${Math.round(box.y)} to ${Math.round(box.y + box.height)} on a ${viewport.height} px screen`)
    await page.getByLabel('Name', { exact: true }).fill('Field notes')
    await page.getByLabel('Web address').fill('https://alice.test')
    await page.locator('.dialog').getByRole('button', { name: 'Publish', exact: true }).click()
    await page.getByText('Published in').waitFor()
    await context.close()
  }
})

const section = (page, name) => page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name, exact: true })

test('the left nav has Garden, Publications and Automations, and each opens with focus on its heading', async () => {
  const { page, context } = await open()
  for (const [name, heading] of [['Publications', 'Publications'], ['Automations', 'Automations'], ['Gardens', 'Personal']]) {
    await section(page, name).click()
    await page.waitForTimeout(100)
    const markedCurrent = name === 'Gardens' ? section(page, 'Personal') : section(page, name)
    assert.equal(await markedCurrent.getAttribute('aria-current'), 'page')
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
  await openPublish(page, 'A publication…')
  await namePublication(page, 'Mysilience', 'https://example.test/blog')
  await page.locator('.dialog').getByRole('button', { name: 'Publish', exact: true }).click()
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
      if (!(await page.getByRole('dialog').isVisible().catch(() => false))) { await page.getByRole('button', { name: 'Open sidebar' }).click(); await page.waitForTimeout(400) }
      const item = page.getByRole('dialog').getByRole('navigation', { name: 'Sections' }).getByRole('button', { name, exact: true })
      const b = await item.boundingBox()
      assert.ok(b.x >= 0 && b.x + b.width <= viewport.width && b.height <= 48, `${name} at ${viewport.width}: ${JSON.stringify(b)}`)
      await item.click()
      await page.waitForTimeout(400)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), viewport.width)
    }
    await context.close()
  }
})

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
    assert.ok(bar.height <= (rows === 2 ? 136 : 112), `at ${width} the header is ${bar.height} px tall`)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    await context.close()
  }
})

test('below 390 px New stays inside the screen', async () => {
  for (const width of [320, 360]) {
    const { page, context } = await open({ width, height: 700 })
    const b = await page.getByRole('button', { name: 'New note' }).boundingBox()
    assert.ok(b.x + b.width <= width, `New at ${width} ends at ${b.x + b.width}`)
    await context.close()
  }
})

test('at phone widths the account menu at the foot of the nav stays inside the screen', async () => {
  for (const width of [320, 360, 390]) {
    const { page, context } = await open({ width, height: 700 })
    await page.getByRole('button', { name: 'Open sidebar' }).click()
    const drawer = page.getByRole('dialog')
    await drawer.waitFor()
    await page.waitForTimeout(400)
    await drawer.locator('button').filter({ hasText: /^\s*\.\.\.\s*$/ }).first().click()
    await page.waitForTimeout(600)
    const rightEdges = await page.evaluate(() => [...document.querySelectorAll('.menu-item, [role=menuitem]')].filter((e) => e.getBoundingClientRect().width > 0).map((e) => Math.round(e.getBoundingClientRect().right)))
    assert.ok(rightEdges.length, `the menu did not open at ${width}`)
    for (const right of rightEdges) assert.ok(right <= width, `a menu item at ${width} ends at ${right}`)
    await context.close()
  }
})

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

test('at 320 x 700 the Publish dialog opens at its top, heading in view, with Cancel focused', async () => {
  const { page, context } = await open({ width: 320, height: 700 })
  await newNote(page, 'Lichen')
  await page.keyboard.press('Enter')
  await page.keyboard.type('See [[Symbiosis')
  await page.locator('.link-picker').waitFor()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  await openPublish(page, 'A publication…')
  await page.locator('.dialog').getByRole('button', { name: 'Publish', exact: true }).waitFor()
  await page.waitForTimeout(300)
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Cancel')
  assert.equal(await page.locator('.dialog').evaluate((d) => d.scrollTop), 0, 'the dialog is scrolled')
  const dialog = await page.locator('.dialog').boundingBox()
  const heading = await page.locator('#pub-title').boundingBox()
  assert.ok(heading.y >= dialog.y, `heading top ${Math.round(heading.y)} is above the dialog's top ${Math.round(dialog.y)}`)
  await context.close()
})

test('after Unpublish the dialog is headed Unpublish', async () => {
  const { page, context } = await open()
  page.on('dialog', (d) => d.accept())
  await newNote(page, 'Moss')
  await page.keyboard.press('Enter')
  await page.keyboard.type('On the oak.')
  await page.waitForTimeout(300)
  await openPublish(page, 'A publication…')
  await namePublication(page, 'Field notes', 'https://alice.test')
  await page.locator('.dialog').getByRole('button', { name: 'Publish', exact: true }).click()
  await page.getByText('Published in').waitFor()
  await page.getByRole('button', { name: 'Done' }).click()
  await openPublish(page, 'Unpublish')
  await page.getByText('Removed from your account').waitFor()
  const heading = (await page.locator('#pub-title').innerText()).trim()
  assert.match(heading, /^Unpublish/, `the heading reads "${heading}"`)
  await context.close()
})

test('the handle in the header carries its full text as a title', async () => {
  const { page, context } = await open({ width: 320, height: 700 })
  assert.equal(await page.locator('.garden-who').getAttribute('title'), '@alice.test')
  await context.close()
})

test("a post's address comes from its title at first publish and stays the same after a rename", async () => {
  const { page, context } = await open()
  await newNote(page, 'Moss on the Oak')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Green on the north side.')
  await page.waitForTimeout(300)
  await openPublish(page, 'A publication…')
  await namePublication(page, 'Field notes', 'https://alice.test')
  await page.locator('.dialog').getByRole('button', { name: 'Publish', exact: true }).click()
  await page.getByText('Published in').waitFor()
  await page.getByRole('button', { name: 'Done' }).click()
  const docPuts = () => page.evaluate(() => window.harnessCalls.filter((c) => c.path.includes('com.atproto.repo.putRecord') && c.body.collection === 'site.standard.document').map((c) => c.body.record.path))
  assert.deepEqual(await docPuts(), ['/moss-on-the-oak'])
  await page.locator('#title').fill('Moss')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  await openPublish(page, 'Publish again…')
  await page.locator('.dialog').getByRole('button', { name: 'Publish', exact: true }).click()
  await page.getByText('Published in').waitFor()
  assert.deepEqual(await docPuts(), ['/moss-on-the-oak', '/moss-on-the-oak'])
  await context.close()
})

const MAIN = 'at:space/did:plc:harnessharnessharnessxx/garden.mysilio.space.garden/main'
const COMPOST = 'at:space/did:plc:harnessharnessharnessxx/garden.mysilio.space.garden/compost'
const inSpace = (page, space) => page.evaluate((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].map((r) => ({ rkey: r.rkey, collection: r.collection, title: r.value?.title, site: r.value?.site })), space)
const creates = (page) => page.evaluate(() => window.harnessCalls.filter((c) => c.path.includes('space.createSpace')).length)
async function asSecondBrowser(page) {
  await page.evaluate(async () => {
    const keepServer = sessionStorage.getItem('harness:server')
    localStorage.clear(); sessionStorage.clear()
    if (keepServer) sessionStorage.setItem('harness:server', keepServer)
    for (const db of (await indexedDB.databases?.()) ?? []) if (db.name) indexedDB.deleteDatabase(db.name)
  })
  await page.reload()
  await ready(page)
}

test('the private garden is made at first sign-in, once', async () => {
  const { page, context } = await open()
  await page.waitForTimeout(1500)
  assert.ok(await page.evaluate((s) => window.harnessSpaces.has(s), MAIN), 'no garden after sign-in, before any note is written')
  assert.equal(await creates(page), 1)
  await page.reload()
  await ready(page)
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
  for (let i = 0; i < 2; i++) { await page.reload(); await ready(page); await page.waitForTimeout(400) }
  const moss = (await inSpace(page, MAIN)).filter((r) => r.title === 'Moss')
  assert.equal(moss.length, 1, `${moss.length} copies of Moss in the garden`)
  assert.equal(moss[0].collection, 'site.standard.document')
  assert.equal(moss[0].site, MAIN)
  assert.equal((await page.evaluate(() => window.harnessCalls.filter((c) => c.path.includes('com.atproto.repo.putRecord')).length)), 0, 'a draft was written to the public repo')
  await context.close()
})

test("a reload onto a note's address never shows the garden header's New or Search before the note", async () => {
  const { page, context } = await open()
  await newNote(page, 'Fern')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Fronds unrolling.')
  await page.waitForTimeout(1500)
  await page.addInitScript(() => {
    window.gardenHeaderSeenOnANotesAddress = false
    const look = () => {
      const onANotesAddress = location.hash.startsWith('#/note/')
      const newOrSearchShows = [...document.querySelectorAll('button, input')].some((e) => e.offsetParent !== null && /^New note|^Search/.test((e.getAttribute('aria-label') || e.getAttribute('placeholder') || e.textContent || '').trim()))
      if (onANotesAddress && newOrSearchShows) window.gardenHeaderSeenOnANotesAddress = true
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
  await page.reload()
  await body(page).waitFor()
  await page.waitForTimeout(1000)
  assert.equal(await page.evaluate(() => window.gardenHeaderSeenOnANotesAddress), false)
  await context.close()
})

test("a saved cover goes to the person's server as the note's coverImage, and another browser shows it", async () => {
  const { page, context } = await open()
  await newNote(page, 'Fern')
  await page.waitForTimeout(800)
  const coverButton = await page.evaluate(() => {
    const column = [...document.querySelectorAll('div')].find((e) => { const s = getComputedStyle(e), b = e.getBoundingClientRect(); return s.position === 'absolute' && s.backgroundColor === 'rgb(243, 244, 246)' && Math.round(b.width) === 40 && e.querySelector('button') })
    const b = column.querySelector(':scope > button').getBoundingClientRect()
    return [b.x + b.width / 2, b.y + b.height / 2]
  })
  await page.mouse.click(coverButton[0], coverButton[1])
  await page.getByRole('dialog').waitFor()
  await page.locator('[role=dialog] input[type=file]').last().setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: solidColourPng(800, 400, [40, 120, 80]) })
  await page.getByRole('dialog').getByRole('button', { name: 'done editing', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'save', exact: true }).click()
  await page.waitForFunction(() => window.harnessCalls.some((c) => c.path.includes('com.atproto.repo.uploadBlob')), null, { timeout: 5000 })
  await page.waitForFunction((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].some((r) => r.value?.title === 'Fern' && r.value?.coverImage?.ref), MAIN, { timeout: 5000 })
  await asSecondBrowser(page)
  await openNoteFromItsCard(page, /^Fern/)
  await page.waitForTimeout(800)
  const coverShows = await page.evaluate(() => [...document.querySelectorAll('img')].some((e) => e.getBoundingClientRect().width > 300 && e.naturalWidth > 0))
  assert.ok(coverShows, "the second browser doesn't show Fern's cover")
  await context.close()
})

test("when the browser won't let Garden keep notes, the garden page and a note's address both say so, not load for ever", async () => {
  for (const address of ['', '#/note/3zzzzzzzzzzzz']) {
    const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
    await context.addInitScript(() => { indexedDB.open = () => { throw new Error('this browser keeps no notes') } })
    const page = await context.newPage()
    await page.goto(`${server.url}/harness${address}`)
    await page.getByText(/won.t let Garden keep notes/).first().waitFor({ timeout: 5000 }).catch(() => {})
    assert.ok(await page.getByText(/won.t let Garden keep notes/).first().isVisible().catch(() => false), `no message at '${address}'`)
    await context.close()
  }
})

test("when the browser won't let Garden keep notes, the Notes nav says neither that the garden is opening nor that notes are kept in this browser", async () => {
  for (const query of ['', '?spaces=404']) {
    const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
    await context.addInitScript(() => { indexedDB.open = () => { throw new Error('this browser keeps no notes') } })
    const page = await context.newPage()
    await page.goto(`${server.url}/harness${query}`)
    await page.getByText(/won.t let Garden keep notes/).first().waitFor({ timeout: 5000 })
    const notesNav = page.getByRole('navigation', { name: 'Notes' })
    await notesNav.waitFor({ timeout: 5000 })
    await page.waitForTimeout(1500)
    assert.equal(await notesNav.getByRole('status').count(), 0, `a sync line shows at '${query}'`)
    const navText = await notesNav.innerText()
    assert.doesNotMatch(navText, /Opening your garden/, `the nav says the garden is opening at '${query}'`)
    assert.doesNotMatch(navText, /kept in this browser/, `the nav says notes are kept in this browser at '${query}'`)
    assert.ok(await page.getByText(/won.t let Garden keep notes/).first().isVisible(), `no banner at '${query}'`)
    await context.close()
  }
})

test("a cover kept only in this browser goes up to the person's server at the next sync, and another browser shows it", async () => {
  const { page, context } = await open()
  await newNote(page, 'Fern')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Fronds unrolling.')
  await page.waitForFunction((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].some((r) => r.value?.title === 'Fern'), MAIN, { timeout: 5000 })
  await page.waitForTimeout(1500)
  const coverKeptOnlyHere = [...solidColourPng(800, 400, [40, 120, 80])]
  await page.evaluate((bytes) => new Promise((resolve, reject) => {
    const req = indexedDB.open('mysilio-garden', 1)
    req.onsuccess = () => {
      const t = req.result.transaction('notes', 'readwrite')
      const store = t.objectStore('notes')
      const all = store.getAll()
      all.onsuccess = () => {
        const fern = all.result.find((n) => n.title === 'Fern')
        const { coverImage: _uploaded, ...rest } = fern
        store.put({ ...rest, cover: new Blob([new Uint8Array(bytes)], { type: 'image/png' }) })
      }
      t.oncomplete = () => resolve(); t.onerror = () => reject(t.error)
    }
    req.onerror = () => reject(req.error)
  }), coverKeptOnlyHere)
  await page.reload()
  await ready(page)
  await page.waitForFunction(() => window.harnessCalls.some((c) => c.path.includes('com.atproto.repo.uploadBlob')), null, { timeout: 8000 })
  await page.waitForFunction((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].some((r) => r.value?.title === 'Fern' && r.value?.coverImage?.ref), MAIN, { timeout: 5000 })
  await asSecondBrowser(page)
  await openNoteFromItsCard(page, /^Fern/)
  await page.waitForTimeout(1200)
  const coverShows = await page.evaluate(() => [...document.querySelectorAll('img')].some((e) => e.getBoundingClientRect().width > 300 && e.naturalWidth > 0))
  assert.ok(coverShows, "the second browser doesn't show Fern's cover")
  await context.close()
})

test('another browser signed in as the same person sees the same notes', async () => {
  const { page, context } = await open()
  await newNote(page, 'Fern')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Fronds unrolling.')
  await page.waitForFunction((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].some((r) => r.value?.title === 'Fern'), MAIN, { timeout: 5000 })
  await asSecondBrowser(page)
  await openNoteFromItsCard(page, /^Fern/)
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

test('the sidebar says nothing about notes living in the private garden', async () => {
  const { page, context } = await open()
  await page.waitForTimeout(800)
  const sidebarText = await page.evaluate(() => [...document.querySelectorAll('body *')]
    .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right <= 257 && [...e.children].every((c) => !c.textContent.trim()) })
    .map((e) => e.textContent).join(' '))
  assert.doesNotMatch(sidebarText, /private garden/i)
  await context.close()
})

test("an edit made elsewhere isn't overwritten: both versions are kept, and Garden says so", async () => {
  const { page, context } = await open()
  await newNote(page, 'Oak')
  await page.keyboard.press('Enter')
  await page.keyboard.type('First words.')
  await page.waitForFunction((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].some((r) => r.value?.title === 'Oak'), MAIN, { timeout: 5000 })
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
  await ready(page)
  await openNoteFromItsCard(page, /^Oak/)
  assert.match(await body(page).innerText(), /First words\. Written offline\./)
  await context.close()
})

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

test("two clashes on one note make two numbered copies of this browser's version", async () => {
  const { page, context } = await open()
  await newNote(page, 'Elm')
  await page.keyboard.press('Enter')
  await page.keyboard.type('One.')
  await page.waitForFunction((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].some((r) => r.value?.title === 'Elm'), MAIN, { timeout: 5000 })
  for (const [other, mine] of [['Other A.', ' Mine A.'], ['Other B.', ' Mine B.']]) {
    await editElsewhere(page, 'Elm', other)
    await openNoteFromItsCard(page, /^Elm$/)
    await body(page).click()
    await page.keyboard.press('End')
    await page.keyboard.type(mine)
    await page.waitForTimeout(1500)
  }
  const titles = (await garden(page)).map((n) => n.title).filter((t) => t?.startsWith('Elm')).sort()
  assert.deepEqual(titles, ['Elm', "Elm (this browser's version 2)", "Elm (this browser's version)"])
  await context.close()
})

test('when the space calls answer 404, notes stay in the browser, Garden says so and stops calling', async () => {
  const context = await browser.newContext({ viewport: { width: 1360, height: 768 } })
  const page = await context.newPage()
  await page.goto(`${server.url}/harness?spaces=404`)
  await ready(page)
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
  await noteCard(page, /^Moss/)
  await context.close()
})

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
  await ready(page)
  await page.getByText('1 note is kept only in this browser').waitFor({ timeout: 5000 })
  await noteCard(page, /^Old note/)
  await page.waitForTimeout(1000)
  const inGarden = () => page.evaluate((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].some((r) => r.value?.title === 'Old note'), MAIN)
  assert.equal(await inGarden(), false, 'the old note was copied to the garden before the click')
  await page.getByRole('button', { name: 'Move it to your garden' }).click()
  await page.waitForFunction((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].some((r) => r.value?.title === 'Old note'), MAIN, { timeout: 5000 })
  await page.reload()
  await ready(page)
  await page.waitForTimeout(800)
  assert.equal(await page.getByText('kept only in this browser').count(), 0, 'the line came back after the move')
  await context.close()
})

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
  await ready(page)
  await page.getByText('1 note is kept only in this browser').waitFor({ timeout: 5000 })
  await openNoteFromItsCard(page, /^Held note/)
  await body(page).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' Edited while held.')
  await page.waitForTimeout(1500)
  const titles = await page.evaluate((s) => [...(window.harnessSpaces.get(s)?.values() ?? [])].map((r) => r.value?.title), MAIN)
  assert.ok(!titles.includes('Held note'), 'editing a held note copied it to the garden')
  await context.close()
})

test('Publications and Automations say the site lives in its own repo, and nothing says Garden builds one', async () => {
  const { page, context } = await open()
  await newNote(page, 'Moss')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Green.')
  await page.waitForTimeout(300)
  await openPublish(page, 'A publication…')
  await namePublication(page, 'Field notes', 'https://example.test/blog')
  await page.locator('.dialog').getByRole('button', { name: 'Publish', exact: true }).click()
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

test('below 1024 px any choice in the drawer closes it: a garden, Today, the compost', async () => {
  const { page, context } = await open({ width: 390, height: 844 })
  await newNote(page, 'Moss')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Green.')
  await page.waitForTimeout(300)
  for (const name of [/^Personal$/, /^Today$/, /^Compost/]) {
    await page.getByRole('button', { name: 'Open sidebar' }).click()
    await page.waitForTimeout(400)
    await page.getByRole('dialog').getByRole('button', { name }).first().click()
    await page.waitForTimeout(500)
    assert.equal(await page.getByRole('dialog').isVisible().catch(() => false), false, `the drawer stayed open after choosing ${name}`)
  }
  await context.close()
})
