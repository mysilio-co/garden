import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dataUrl, isExternal, knotFiles, resolvePath, typeOf } from '@/lib/preview'
import { latestActs, listProposals, proposalsFrom, unchangedSinceShown, type Proposal } from '@/lib/proposals'

const REPO = 'did:plc:repositoryrepositoryrepo'
const FORK = 'did:plc:forkforkforkforkforkforkf'
const ticket = (n: string, extra: Record<string, unknown> = {}) => ({ uri: `at://${REPO}/org.tangled.track.ticket/${n}`, value: { title: { text: `Change ${n}` }, state: 'open', targetBranch: 'main', ...extra } })
const patch = (key: string, n: string, head: string, extra: Record<string, unknown> = {}) => ({ uri: `at://${REPO}/org.tangled.review.patch/${key}`, value: { ticket: n, base: { $type: 'org.tangled.git.oid', oid: 'b0' }, head: { $type: 'org.tangled.git.oid', oid: head }, ...extra } })

test('a page path resolves against the page it is on, and leaves the site never', () => {
  assert.equal(resolvePath('index.html', 'site.css'), 'site.css')
  assert.equal(resolvePath('about/index.html', '../site.css'), 'site.css')
  assert.equal(resolvePath('about/index.html', 'img/a%20b.png?v=2#x'), 'about/img/a b.png')
  assert.equal(resolvePath('index.html', 'about/'), 'about/index.html')
  assert.equal(resolvePath('index.html', '/'), 'index.html')
  assert.equal(resolvePath('a/b/c.html', '../../../../etc/passwd'), 'etc/passwd')
  for (const ref of ['https://example.org/x.png', '//example.org/x.png', 'mailto:a@b', 'javascript:alert(1)', 'data:image/png;base64,AA', '#top', ''])
    assert.equal(resolvePath('index.html', ref), null, ref)
})

test('only another host counts as outside the site', () => {
  assert.equal(isExternal('https://example.org/a.css'), true)
  assert.equal(isExternal('//example.org/a.css'), true)
  assert.equal(isExternal('data:image/png;base64,AA'), false)
  assert.equal(isExternal('site.css'), false)
})

test('files are typed by their extension, and inlined as data', () => {
  assert.equal(typeOf('a/B.PNG'), 'image/png')
  assert.equal(typeOf('font.woff2'), 'font/woff2')
  assert.equal(typeOf('noext'), 'application/octet-stream')
  assert.equal(dataUrl(new Uint8Array([104, 105]), 'text/plain'), 'data:text/plain;base64,aGk=')
})

test("a site's files are read at the exact version proposed, and a missing one is null", async () => {
  const asked: string[] = []
  const files = knotFiles('https://knot.example.test', FORK, 'c0ffee', async (url) => {
    asked.push(url)
    return url.includes('path=gone') ? new Response('', { status: 404 }) : new Response(new Uint8Array([1, 2, 3]))
  })
  assert.deepEqual([...(await files.read('a/b.css'))!], [1, 2, 3])
  assert.equal(await files.read('gone'), null)
  const q = new URL(asked[0]).searchParams
  assert.deepEqual([q.get('repo'), q.get('ref'), q.get('path')], [FORK, 'c0ffee', 'a/b.css'])
})

test('a proposal is an open ticket with a target, its newest patch by date, from the fork it names, and a patch naming no fork is none', () => {
  const found = proposalsFrom(
    [ticket('1'), ticket('2', { state: 'closed' }), ticket('3', { targetBranch: undefined }), ticket('4'), ticket('5')],
    [
      patch('k1', '1', 'h-old', { createdAt: '2026-12-16T01:00:00Z' }),
      patch('k2', '1', 'h-new', { createdAt: '2026-12-16T02:00:00Z', source: { repo: FORK, branch: 'x' } }),
      patch('k3', '2', 'h-closed'),
      patch('k4', '3', 'h-issue'),
      patch('k5', '4', ''),
      patch('k6', '5', 'h-nofork'),
    ],
  )
  assert.deepEqual(found, [{ ticket: `at://${REPO}/org.tangled.track.ticket/1`, title: 'Change 1', targetBranch: 'main', base: 'b0', head: 'h-new', sourceRepo: FORK, patchKeys: ['k1', 'k2'] }])
})

test('Approve holds only while the proposal is exactly what was shown', () => {
  const shown: Proposal = { ticket: 't', title: '', targetBranch: 'main', base: 'b', head: 'h1', sourceRepo: FORK, patchKeys: ['k1'], author: 'did:plc:agentagentagentagentagen' }
  assert.equal(unchangedSinceShown({ ...shown }, shown), true)
  assert.equal(unchangedSinceShown(undefined, shown), false)
  assert.equal(unchangedSinceShown({ ...shown, head: 'h2' }, shown), false)
  assert.equal(unchangedSinceShown({ ...shown, patchKeys: ['k1', 'k2'] }, shown), false)
  assert.equal(unchangedSinceShown({ ...shown, patchKeys: ['k0'] }, shown), false)
  assert.equal(unchangedSinceShown({ ...shown, patchKeys: [''] }, { ...shown, patchKeys: [''] }), false)
})

test("only a proposal whose ticket an agent of the garden last edited, from that agent's own repository, is shown", async () => {
  const AGENT = 'did:plc:agentagentagentagentagen'
  const OTHER = 'did:plc:otherotherotherotherother'
  const KNOT = 'https://knot.example.test'
  const forks: Record<string, string> = { 'did:plc:forkofagent': AGENT, 'did:plc:forkofother': OTHER }
  const editors: Record<string, string> = { '1': AGENT, '2': OTHER, '3': AGENT, '4': OTHER }
  let merged: string[] = []
  const sources: Record<string, string> = { '1': 'did:plc:forkofagent', '2': 'did:plc:forkofagent', '3': 'did:plc:forkofother', '4': 'did:plc:forkofother' }
  const fetcher = async (url: string) => {
    const u = new URL(url)
    const q = u.searchParams
    if (u.host === 'plc.example.test') return new Response(JSON.stringify({ id: u.pathname.slice(1), service: [{ id: '#tangled_knot', type: 'TangledKnot', serviceEndpoint: KNOT }] }))
    if (u.pathname.endsWith('listRecords') && q.get('collection') === 'org.tangled.track.ticket') return new Response(JSON.stringify({ records: ['1', '2', '3', '4'].map((n) => ticket(n)) }))
    if (u.pathname.endsWith('listRecords')) return new Response(JSON.stringify({ records: ['1', '2', '3', '4'].map((n) => patch(`k${n}`, n, `h${n}`, { source: { repo: sources[n] } })) }))
    if (u.pathname.endsWith('listRecordVersions')) return new Response(JSON.stringify({ versions: [{ editor: editors[String(q.get('uri')).split('/').pop()!] }] }))
    if (u.pathname.endsWith('getRecord')) return new Response(JSON.stringify({ value: { declaration: { owner: forks[String(q.get('repo'))], name: 'site' } } }))
    if (u.pathname.endsWith('listCommits')) return new Response(JSON.stringify({ commits: [...merged, 'b0'].map((hash) => ({ hash })) }))
    return new Response('', { status: 404 })
  }
  const shown = await listProposals(KNOT, REPO, [AGENT], 'https://plc.example.test', fetcher)
  assert.deepEqual(shown.map((p) => [p.head, p.author]), [['h1', AGENT]])
  assert.deepEqual(await listProposals(KNOT, REPO, [], 'https://plc.example.test', fetcher), [])
  merged = ['merge', 'h1']
  assert.deepEqual(await listProposals(KNOT, REPO, [AGENT], 'https://plc.example.test', fetcher), [], 'a change already in its target branch is still proposed')
})

test("an agent's latest act is its open proposal's title, else its latest chat message, and an agent with neither has none", () => {
  const A = 'did:plc:agentaaaaaaaaaaaaaaaaaaaa'
  const B = 'did:plc:agentbbbbbbbbbbbbbbbbbbbb'
  const C = 'did:plc:agentcccccccccccccccccccc'
  const D = 'did:plc:agentdddddddddddddddddddd'
  const proposal = (author: string, title: string): Proposal => ({ ticket: `t-${title}`, title, targetBranch: 'main', base: 'b', head: 'h', sourceRepo: FORK, patchKeys: ['k'], author })
  const said = (from: string, text: string, at: string) => ({ uri: `u-${at}`, cid: null, from, text, at, parent: null })
  const acts = latestActs(
    [A, B, C, D],
    [proposal(A, 'New header'), proposal(C, '  ')],
    [said(A, 'Working on it.', '2026-12-18T01:00:00Z'), said(B, 'First.', '2026-12-18T01:00:00Z'), said(B, 'Done with the about page.', '2026-12-18T02:00:00Z'), said(C, 'Untitled change up.', '2026-12-18T02:00:00Z'), said('did:plc:ownerownerownerownerowne', 'Hello', '2026-12-18T03:00:00Z')],
  )
  assert.deepEqual(acts, { [A]: 'New header', [B]: 'Done with the about page.', [C]: 'Untitled change up.' })
})
