import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  asText, getFile, getIssue, getTree, knotEndpoint, listAllIssues, listBranches, listDeclarations, listIssues, openRepository, publicPds, readDeclaration, serviceEndpoint, sortIssues, verifiedHandle,
  type Fetcher,
} from '@/lib/tangled'
import { parseRepositoryHash, repositoryHash, type RepositoryRoute } from '@/lib/tangled-routes'

const OWNER = 'did:plc:ownerownerownerownerowne'
const REPO = 'did:plc:repositoryrepositoryrepo'
const KNOT = 'https://knot.example.test'
const PLC = 'https://plc.example.test'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
type Route = [match: string, answer: () => Response]
function fetcherFor(routes: Route[], seen: string[] = []): Fetcher {
  return async (url) => {
    seen.push(url)
    const hit = routes.find(([m]) => url.includes(m))
    return hit ? hit[1]() : json({ error: 'NotFound' }, 404)
  }
}
const repoDoc = { id: REPO, service: [{ id: '#atproto_pds', serviceEndpoint: KNOT }, { id: '#tangled_knot', type: 'TangledKnot', serviceEndpoint: `${KNOT}/` }] }
const manifest = (owner = OWNER, name = 'site') => ({ value: { $type: 'org.tangled.repo.manifest', description: 'The site', declaration: { owner, name } } })

test("a repository's knot is the #tangled_knot service in its identity, with any trailing slash dropped", () => {
  assert.equal(serviceEndpoint(repoDoc, 'tangled_knot'), KNOT)
  assert.equal(serviceEndpoint({ service: [{ id: `${REPO}#tangled_knot`, serviceEndpoint: KNOT }] }, 'tangled_knot'), KNOT)
  assert.equal(serviceEndpoint({ service: [] }, 'tangled_knot'), null)
})

test("a knot is called at its endpoint's origin, plain http only on this machine", () => {
  const doc = (endpoint: string) => ({ service: [{ id: '#tangled_knot', serviceEndpoint: endpoint }] })
  assert.equal(knotEndpoint(doc(`${KNOT}/repo/r2gtlwcal4a3d57o4rmjp6gbae`)), KNOT)
  assert.equal(knotEndpoint(doc('http://127.0.0.1:5555/repo/x')), 'http://127.0.0.1:5555')
  assert.equal(knotEndpoint(doc('http://localhost:2583')), 'http://localhost:2583')
  assert.equal(knotEndpoint(doc('http://knot.example.test/repo/x')), null)
  assert.equal(knotEndpoint(doc('ftp://knot.example.test')), null)
  assert.equal(knotEndpoint({ service: [] }), null)
})

test("declarations are read from the person's own account, every page, by name", async () => {
  const seen: string[] = []
  const pages = [
    { records: [{ uri: `at://${OWNER}/org.tangled.repo.declaration/zeta`, value: { repo: REPO } }], cursor: 'zeta' },
    { records: [{ uri: `at://${OWNER}/org.tangled.repo.declaration/alpha`, value: { repo: 'did:plc:other' } }, { uri: `at://${OWNER}/org.tangled.repo.declaration/bad`, value: { repo: 7 } }], cursor: 'alpha' },
    { records: [] },
  ]
  const found = await listDeclarations(async (path) => { seen.push(path); return json(pages[seen.length - 1]) }, OWNER)
  assert.deepEqual(found, [{ name: 'alpha', repoDid: 'did:plc:other' }, { name: 'zeta', repoDid: REPO }])
  assert.ok(seen.every((p) => p.startsWith('/xrpc/com.atproto.repo.listRecords?') && p.includes('collection=org.tangled.repo.declaration')))
  assert.ok(seen[1].includes('cursor=zeta'))
})

test('a repository is confirmed only when the knot names the same owner and name', async () => {
  const routes = (m: unknown): Route[] => [[`${PLC}/${REPO}`, () => json(repoDoc)], ['org.tangled.repo.manifest', () => json(m)]]
  const ok = await openRepository(OWNER, { name: 'site', repoDid: REPO }, PLC, fetcherFor(routes(manifest())))
  assert.equal(ok.confirmed, true)
  assert.equal(ok.knot, KNOT)
  assert.equal(ok.description, 'The site')
  assert.equal(ok.problem, undefined)
  const other = await openRepository(OWNER, { name: 'site', repoDid: REPO }, PLC, fetcherFor(routes(manifest('did:plc:someoneelse'))))
  assert.equal(other.confirmed, false)
  assert.match(other.problem ?? '', /Not confirmed/)
  const renamed = await openRepository(OWNER, { name: 'site', repoDid: REPO }, PLC, fetcherFor(routes(manifest(OWNER, 'old'))))
  assert.equal(renamed.confirmed, false)
})

test("an unreachable knot or identity is said, and doesn't stop the list", async () => {
  const down: Fetcher = async () => { throw new TypeError('Failed to fetch') }
  const r = await openRepository(OWNER, { name: 'site', repoDid: REPO }, PLC, down)
  assert.equal(r.confirmed, false)
  assert.match(r.problem ?? '', /No answer from plc\.example\.test/)
  const noKnot = await openRepository(OWNER, { name: 'site', repoDid: REPO }, PLC, fetcherFor([[`${PLC}/${REPO}`, () => json({ service: [] })]]))
  assert.match(noKnot.problem ?? '', /names no knot/)
})

test("another account's declaration is read from its own server, found through its identity", async () => {
  const seen: string[] = []
  const pds = await publicPds(OWNER, PLC, fetcherFor([
    [`${PLC}/${OWNER}`, () => json({ service: [{ id: '#atproto_pds', serviceEndpoint: 'https://pds.example.test' }] })],
    ['pds.example.test/xrpc/com.atproto.repo.getRecord', () => json({ value: { repo: REPO } })],
  ], seen))
  assert.deepEqual(await readDeclaration(pds, OWNER, 'site'), { name: 'site', repoDid: REPO })
  assert.ok(seen[1].startsWith('https://pds.example.test/xrpc/com.atproto.repo.getRecord?') && seen[1].includes('rkey=site'))
  assert.equal(await readDeclaration(async () => json({ error: 'RecordNotFound' }, 400), OWNER, 'gone'), null)
})

test('branches put the default first and keep the total', async () => {
  const b = await listBranches(KNOT, REPO, fetcherFor([['org.tangled.git.listBranches', () => json({ branches: [{ name: 'dev' }, { name: 'main' }], defaultBranch: 'main', total: 7 })]]))
  assert.deepEqual(b, { names: ['main', 'dev'], defaultBranch: 'main', total: 7 })
})

test('a tree lists folders before files, each by name, with its last change', async () => {
  const seen: string[] = []
  const commit = { hash: 'abc123', message: 'First line\n\nMore', author: { name: 'Fern', email: 'f@example.test', when: '2026-12-01T00:00:00Z' } }
  const t = await getTree(KNOT, REPO, 'main', 'src', fetcherFor([['org.tangled.git.getTree', () => json({ entries: [
    { name: 'z.ts', mode: '0100644', size: 10, lastCommit: commit },
    { name: 'lib', mode: '0040000', size: 0 },
    { name: 'a.ts', mode: '0100644', size: 3 },
  ], lastCommit: commit })]], seen))
  assert.deepEqual(t.entries.map((e) => [e.name, e.isFolder]), [['lib', true], ['a.ts', false], ['z.ts', false]])
  assert.equal(t.entries[2].lastCommit?.message, 'First line\n\nMore')
  assert.equal(t.lastCommit?.hash, 'abc123')
  assert.ok(seen[0].startsWith(`${KNOT}/xrpc/org.tangled.git.getTree?`) && seen[0].includes('ref=main') && seen[0].includes('path=src'))
})

test("a knot's error is reported with its status and code", async () => {
  await assert.rejects(getTree(KNOT, REPO, 'nope', '', fetcherFor([['getTree', () => json({ error: 'RefNotFound' }, 400)]])), /answered 400 \(RefNotFound\)/)
})

test('a file is shown as text, as an image by its name, or said to be binary', async () => {
  const bytes = (b: Uint8Array) => fetcherFor([['getBlob', () => new Response(b as Uint8Array<ArrayBuffer>)]])
  const text = await getFile(KNOT, REPO, 'main', 'README.md', bytes(new TextEncoder().encode('# Hello\n')))
  assert.deepEqual(text, { kind: 'text', text: '# Hello\n', truncated: false })
  const image = await getFile(KNOT, REPO, 'main', 'logo.PNG', bytes(new Uint8Array([137, 80, 78, 71])))
  assert.equal(image.kind, 'image')
  assert.equal(image.kind === 'image' && image.blob.type, 'image/png')
  const binary = await getFile(KNOT, REPO, 'main', 'font.woff2', bytes(new Uint8Array([0, 1, 2, 3])))
  assert.deepEqual(binary, { kind: 'binary', size: 4 })
  assert.equal(asText(new Uint8Array([0xc3, 0x28])), null)
  const long = asText(new TextEncoder().encode('a'.repeat(200_001)))
  assert.equal(long?.truncated, true)
  assert.equal(long?.text.length, 200_000)
})

test('issues are tickets without a target branch; pull requests are left out', async () => {
  const records = [
    { uri: `at://${REPO}/org.tangled.track.ticket/1`, value: { $type: 'org.tangled.track.ticket', title: { text: 'Old' }, body: { text: 'Body' }, state: 'closed', createdAt: '2026-01-01T00:00:00Z' } },
    { uri: `at://${REPO}/org.tangled.track.ticket/2`, value: { $type: 'org.tangled.track.ticket', title: 'Plain title', state: 'open', createdAt: '2026-02-01T00:00:00Z' } },
    { uri: `at://${REPO}/org.tangled.track.ticket/3`, value: { $type: 'org.tangled.track.ticket', title: { text: 'A pull' }, state: 'open', targetBranch: 'main', createdAt: '2026-03-01T00:00:00Z' } },
    { uri: `at://${REPO}/org.tangled.track.ticket/4`, value: { $type: 'org.tangled.track.ticket', title: { text: 'Newer open' }, state: 'open', createdAt: '2026-04-01T00:00:00Z' } },
  ]
  const page = await listIssues(KNOT, REPO, undefined, fetcherFor([['collection=org.tangled.track.ticket', () => json({ records, cursor: '4' })]]))
  assert.deepEqual(page.issues.map((i) => i.number), ['1', '2', '4'])
  assert.equal(page.cursor, '4')
  assert.deepEqual(sortIssues(page.issues).map((i) => [i.number, i.state]), [['4', 'open'], ['2', 'open'], ['1', 'closed']])
  assert.equal(page.issues[0].title, 'Old')
  assert.equal(page.issues[0].body, 'Body')
  assert.equal(page.issues[1].title, 'Plain title')
  const last = await listIssues(KNOT, REPO, '4', fetcherFor([['cursor=4', () => json({ records: [], cursor: '4' })]]))
  assert.equal(last.cursor, undefined)
})

test("one issue is read by its number, and a missing one is null", async () => {
  const one = await getIssue(KNOT, REPO, '2', fetcherFor([['rkey=2', () => json({ uri: `at://${REPO}/org.tangled.track.ticket/2`, value: { $type: 'org.tangled.track.ticket', title: { text: 'T' }, state: 'open' } })]]))
  assert.equal(one?.title, 'T')
  assert.equal(await getIssue(KNOT, REPO, '9', fetcherFor([['rkey=9', () => json({ error: 'RecordNotFound' }, 400)]])), null)
})

test('repository addresses read back as the same route', () => {
  const routes: RepositoryRoute[] = [
    { owner: OWNER, name: 'site', tab: 'files', ref: null, path: '' },
    { owner: OWNER, name: 'site', tab: 'files', ref: 'feature/two words', path: '' },
    { owner: OWNER, name: 'site', tab: 'files', ref: 'main', path: 'src/a b' },
    { owner: OWNER, name: 'site', tab: 'file', ref: 'main', path: 'src/#odd?.md' },
    { owner: OWNER, name: 'site', tab: 'issues' },
    { owner: OWNER, name: 'site', tab: 'issue', number: '3m2abc' },
  ]
  for (const r of routes) assert.deepEqual(parseRepositoryHash(repositoryHash(r)), r)
  assert.equal(parseRepositoryHash('#/repositories'), 'list')
})

test('a malformed repository address is no route', () => {
  for (const h of ['#/repositories/', '#/repositories/notadid/site', `#/repositories/${OWNER}`, `#/repositories/${OWNER}/site/blob/main`,
    `#/repositories/${OWNER}/site/tree/main/../secret`, `#/repositories/${OWNER}/site/other`, `#/repositories/${OWNER}/site/tree/%E0%A4%A`])
    assert.equal(parseRepositoryHash(h), null, h)
  assert.equal(parseRepositoryHash('#/publications'), null)
})

test('all issue pages are read and sorted by date, since knots order keys as text', async () => {
  const ticket = (n: string, createdAt: string, state = 'open') => ({ uri: `at://${REPO}/org.tangled.track.ticket/${n}`, value: { $type: 'org.tangled.track.ticket', title: { text: n }, state, createdAt } })
  const pages: Record<string, unknown> = {
    first: { records: [ticket('1', '2025-01-01T00:00:00Z'), ticket('100', '2025-06-01T00:00:00Z', 'closed')], cursor: '100' },
    '100': { records: [ticket('20', '2025-02-01T00:00:00Z'), ticket('9', '2025-01-15T00:00:00Z')], cursor: '9' },
    '9': { records: [], cursor: '9' },
  }
  const fetcher: Fetcher = async (url) => json(pages[new URL(url).searchParams.get('cursor') ?? 'first'])
  const all = await listAllIssues(KNOT, REPO, fetcher)
  assert.equal(all.complete, true)
  assert.deepEqual(all.issues.map((i) => i.number), ['20', '9', '1', '100'])
  const capped = await listAllIssues(KNOT, REPO, fetcher, 1)
  assert.equal(capped.complete, false)
  assert.deepEqual(capped.issues.map((i) => i.number), ['1', '100'])
})

test('an agent is named by the handle in its DID document only when the handle resolver answers with the same DID', async () => {
  const DID = 'did:plc:agentagentagentagentagen'
  const PLC = 'https://plc.example.test'
  const RESOLVER = 'https://resolver.example.test'
  const answers = (aka: unknown, resolved: Record<string, string>, resolverUp = true) => async (url: string) => {
    const u = new URL(url)
    if (u.host === 'plc.example.test') return new Response(JSON.stringify({ id: DID, alsoKnownAs: aka }))
    if (!resolverUp) throw new TypeError('offline')
    const did = resolved[u.searchParams.get('handle') ?? '']
    return did ? new Response(JSON.stringify({ did })) : new Response(JSON.stringify({ error: 'InvalidRequest' }), { status: 400 })
  }
  assert.equal(await verifiedHandle(DID, PLC, RESOLVER, answers(['at://agent.example.test'], { 'agent.example.test': DID })), 'agent.example.test')
  assert.equal(await verifiedHandle(DID, PLC, RESOLVER, answers(['at://owner.example.test'], { 'owner.example.test': 'did:plc:someoneelsesomeoneelseso' })), null)
  assert.equal(await verifiedHandle(DID, PLC, RESOLVER, answers(['at://agent.example.test'], {})), null)
  assert.equal(await verifiedHandle(DID, PLC, RESOLVER, answers(['at://agent.example.test'], { 'agent.example.test': DID }, false)), null)
  assert.equal(await verifiedHandle(DID, PLC, RESOLVER, answers([], {})), null)
  assert.equal(await verifiedHandle(DID, PLC, RESOLVER, answers('at://agent.example.test', { 'agent.example.test': DID })), null)
})
