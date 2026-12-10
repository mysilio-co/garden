// A publication's site as its own server app: the same pages a reader meets in the static build, read live
// from the PDS, cached for the revalidate time, so a new post appears with no build and no code change.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { DID, fakePds, startSite } from './helpers.mjs'

const PUB = `at://${DID}/site.standard.publication/3pub0000000aa`
const publication = { uri: PUB, value: { $type: 'site.standard.publication', name: 'Field notes', url: 'https://example.test', description: 'Notes from walks.' } }
const doc = (rkey, title, path, publishedAt, tags = []) => ({
  uri: `at://${DID}/site.standard.document/${rkey}`,
  value: { $type: 'site.standard.document', site: PUB, path, title, publishedAt, tags, description: `${title}, briefly.`,
    content: { $type: 'pub.leaflet.content', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [
      { $type: 'pub.leaflet.pages.linearDocument#block', block: { $type: 'pub.leaflet.blocks.text', plaintext: `About ${title}.` } }] }] } },
})
const REVALIDATE = 2
let pds, site
before(async () => {
  pds = await fakePds({ publication, documents: [
    doc('3aaaaaaaaaaaa', 'Moss', '/moss', '2026-12-01T10:00:00.000Z', ['field', 'green']),
    doc('3bbbbbbbbbbbb', 'Fern', '/fern', '2026-12-05T10:00:00.000Z', ['green']),
  ] })
  site = await startSite({ publication: PUB, plcDirectory: pds.url, revalidate: REVALIDATE })
})
after(() => { site?.stop(); pds?.close() })
const get = async (p) => { const r = await fetch(site.url + p); return { status: r.status, build: r.headers.get('x-site-build'), type: r.headers.get('content-type'), text: await r.text() } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

test("the site serves the reader's pages from the PDS: index, post, tag page, verification", async () => {
  const index = await get('/')
  assert.equal(index.status, 200)
  assert.ok(index.text.indexOf('Fern') < index.text.indexOf('Moss'), 'index not newest first')
  const moss = await get('/moss')
  assert.equal(moss.status, 200)
  assert.match(moss.text, /<h1>Moss<\/h1>/)
  assert.match(moss.text, /Published <time datetime="2026-12-01T10:00:00.000Z">Dec 1, 2026<\/time>/)
  assert.match(moss.text, new RegExp(`<link rel="site.standard.document" href="at://${DID}/site.standard.document/3aaaaaaaaaaaa">`))
  const green = await get('/tags/green')
  assert.equal(green.status, 200)
  assert.match(green.text, /Moss/)
  assert.match(green.text, /Fern/)
  const wk = await get('/.well-known/site.standard.publication')
  assert.equal(wk.status, 200)
  assert.equal(wk.text.trim(), PUB)
  assert.equal((await get('/no-such-post')).status, 404)
})

test('every page is plain: no scripts and nothing from another origin', async () => {
  for (const p of ['/', '/moss', '/tags/green']) {
    const { text } = await get(p)
    assert.doesNotMatch(text, /<script/i, `${p} has a script`)
    assert.doesNotMatch(text, /<(img|iframe|video|audio|source)[^>]+src="(https?:)?\/\//i, `${p} loads media from another origin`)
    assert.doesNotMatch(text, /<link[^>]+rel="(stylesheet|preload|icon)"[^>]+href="(https?:)?\/\//i, `${p} loads a file from another origin`)
  }
})

test('the site only reads from the PDS: no write call at all', async () => {
  await get('/'); await get('/moss')
  const writes = pds.state.requests.filter((p) => /putRecord|createRecord|deleteRecord|applyWrites|uploadBlob/.test(p))
  assert.deepEqual(writes, [])
})

test('within the revalidate time, readers are served from the cache, not a fetch each', async () => {
  await get('/'); await sleep(REVALIDATE * 1000 + 500); await get('/') // settle the cache
  const before = pds.state.requests.length
  for (let i = 0; i < 5; i++) await get('/')
  const fetched = pds.state.requests.length - before
  assert.ok(fetched <= 2, `five loads within ${REVALIDATE} s made ${fetched} PDS requests`)
})

test('a post published after the site started is listed after the revalidate time, with no new build', async () => {
  const first = await get('/')
  assert.doesNotMatch(first.text, /Lichen/)
  pds.state.documents.push(doc('3cccccccccccc', 'Lichen', '/lichen', '2026-12-08T10:00:00.000Z', ['field']))
  let later
  for (let i = 0; i < 10; i++) { await sleep(1000); later = await get('/'); if (/Lichen/.test(later.text)) break }
  assert.match(later.text, /Lichen/, `not listed ${10} s after publishing`)
  assert.equal(later.build, first.build, 'the build changed')
  assert.equal((await get('/lichen')).status, 200)
})

// Against the local rig, when it's running: RIG_PLC, RIG_PUBLICATION (the publication's AT-URI), RIG_HANDLE and
// TEST_PASSWORD. The GitHub workflow has no rig, so this test skips there.
const rig = process.env.RIG_PLC && process.env.RIG_PUBLICATION && process.env.TEST_PASSWORD
test('against the rig: a post published through the PDS shows on the running site with the same build', { skip: rig ? false : 'no rig (set RIG_PLC, RIG_PUBLICATION, TEST_PASSWORD)' }, async () => {
  const live = await startSite({ publication: process.env.RIG_PUBLICATION, plcDirectory: process.env.RIG_PLC, revalidate: REVALIDATE })
  try {
    const did = process.env.RIG_PUBLICATION.split('/')[2]
    const docDoc = await (await fetch(`${process.env.RIG_PLC}/${did}`)).json()
    const pdsUrl = docDoc.service.find((s) => s.id === '#atproto_pds').serviceEndpoint
    const call = async (m, body, tok) => (await fetch(`${pdsUrl}/xrpc/${m}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify(body) })).json()
    const s = await call('com.atproto.server.createSession', { identifier: process.env.RIG_HANDLE ?? 'alice.test', password: process.env.TEST_PASSWORD })
    const before = await (await fetch(live.url + '/')).text()
    const title = `Rig post ${Date.now()}`
    assert.doesNotMatch(before, new RegExp(title))
    const path = `/rig-post-${Date.now()}`
    await call('com.atproto.repo.createRecord', { repo: s.did, collection: 'site.standard.document', record: { $type: 'site.standard.document', site: process.env.RIG_PUBLICATION, path, title, publishedAt: new Date().toISOString(),
      content: { $type: 'pub.leaflet.content', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [{ $type: 'pub.leaflet.pages.linearDocument#block', block: { $type: 'pub.leaflet.blocks.text', plaintext: 'Published while the site ran.' } }] }] } } }, s.accessJwt)
    const b0 = (await fetch(live.url + '/')).headers.get('x-site-build')
    let text = ''
    for (let i = 0; i < 10 && !text.includes(title); i++) { await sleep(1000); text = await (await fetch(live.url + '/')).text() }
    assert.ok(text.includes(title), 'the new post never showed')
    assert.equal((await fetch(live.url + '/')).headers.get('x-site-build'), b0)
  } finally { live.stop() }
})

// A publication with more posts than one listRecords page: every post is on the site, not only the first page.
test('a publication whose posts span several listRecords pages lists every post', async () => {
  const docs = ['Ash', 'Birch', 'Cedar', 'Dogwood', 'Elm'].map((t, i) => doc(`3p${i}aaaaaaaaaa`, t, `/${t.toLowerCase()}`, `2026-11-0${i + 1}T10:00:00.000Z`))
  const paged = await fakePds({ publication, documents: docs, pageSize: 2 })
  const s = await startSite({ publication: PUB, plcDirectory: paged.url, revalidate: REVALIDATE })
  try {
    const text = await (await fetch(s.url + '/')).text()
    for (const t of ['Ash', 'Birch', 'Cedar', 'Dogwood', 'Elm']) assert.match(text, new RegExp(t), `${t} is missing from the index`)
    assert.ok(paged.state.requests.filter((p) => p.endsWith('listRecords')).length >= 3, 'the pages were not followed')
  } finally { s.stop(); paged.close() }
})
