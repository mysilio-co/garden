import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dataUrl, isExternal, knotFiles, resolvePath, typeOf } from '@/lib/preview'
import { proposalsFrom, unchangedSinceShown, type Proposal } from '@/lib/proposals'

const REPO = 'did:plc:repositoryrepositoryrepo'
const FORK = 'did:plc:forkforkforkforkforkforkf'
const ticket = (n: string, extra: Record<string, unknown> = {}) => ({ uri: `at://${REPO}/org.tangled.track.ticket/${n}`, value: { title: { text: `Change ${n}` }, state: 'open', targetBranch: 'main', ...extra } })
const patch = (key: string, n: string, head: string, extra: Record<string, unknown> = {}) => ({ uri: `at://${REPO}/org.tangled.review.patch/${key}`, value: { ticket: `at://${REPO}/org.tangled.track.ticket/${n}`, base: 'b0', head, ...extra } })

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

test('a proposal is an open ticket with a target, its newest patch by date, from the fork it names', () => {
  const found = proposalsFrom(
    [ticket('1'), ticket('2', { state: 'closed' }), ticket('3', { targetBranch: undefined }), ticket('4')],
    [
      patch('k1', '1', 'h-old', { createdAt: '2026-12-16T01:00:00Z' }),
      patch('k2', '1', 'h-new', { createdAt: '2026-12-16T02:00:00Z', source: { repo: FORK, branch: 'x' } }),
      patch('k3', '2', 'h-closed'),
      patch('k4', '3', 'h-issue'),
      patch('k5', '4', ''),
    ],
    REPO,
  )
  assert.deepEqual(found, [{ ticket: `at://${REPO}/org.tangled.track.ticket/1`, title: 'Change 1', base: 'b0', head: 'h-new', sourceRepo: FORK, patchKeys: ['k1', 'k2'] }])
})

test('Approve holds only while the proposal is exactly what was shown', () => {
  const shown: Proposal = { ticket: 't', title: '', base: 'b', head: 'h1', sourceRepo: FORK, patchKeys: ['k1'] }
  assert.equal(unchangedSinceShown({ ...shown }, shown), true)
  assert.equal(unchangedSinceShown(undefined, shown), false)
  assert.equal(unchangedSinceShown({ ...shown, head: 'h2' }, shown), false)
  assert.equal(unchangedSinceShown({ ...shown, patchKeys: ['k1', 'k2'] }, shown), false)
  assert.equal(unchangedSinceShown({ ...shown, patchKeys: ['k0'] }, shown), false)
  assert.equal(unchangedSinceShown({ ...shown, patchKeys: [''] }, { ...shown, patchKeys: [''] }), false)
})
