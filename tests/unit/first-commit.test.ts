import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { FIRST_COMMIT, firstPush, startIfEmpty } from '@/lib/first-commit'

const REPO = 'did:plc:emptyrepositoryxxxxxxxxx'
const KNOT = 'https://knot.test'
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
const AUDIENCE = 'did:web:knot.test#tangled_knot'

function world({ branches = [[]] as string[][], answer = () => new Response('000eunpack ok\n0018ok refs/heads/main\n0000') } = {}) {
  const sent: (RequestInit & { url: string })[] = []
  const tokens: URLSearchParams[] = []
  let reads = 0
  const fetcher = async () => { const names = branches[Math.min(reads++, branches.length - 1)]; return Response.json({ branches: names.map((name) => ({ name })), total: names.length, defaultBranch: 'main' }) }
  const signer = { did: 'did:plc:person', fetchHandler: async (p: string) => { tokens.push(new URL(p, KNOT).searchParams); return Response.json({ token: 'a-token' }) } }
  const post = async (url: string, init: RequestInit) => { sent.push({ url, ...init }); return answer() }
  return { sent, tokens, start: () => startIfEmpty(signer, REPO, fetcher, post, KNOT, AUDIENCE) }
}

test('git itself takes the push into an empty repository, and refuses it when main exists', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'first-'))
  const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: ENV })
  const push = () => execFileSync('git', ['receive-pack', '--stateless-rpc', dir], { input: firstPush(), env: ENV }).toString('latin1')
  try {
    git('init', '-q', '--bare', '--object-format=sha1')
    assert.match(push(), /unpack ok\n.*ok refs\/heads\/main\n/s)
    git('fsck', '--strict')
    assert.equal(git('rev-parse', 'refs/heads/main').trim(), FIRST_COMMIT)
    assert.equal(git('ls-tree', '--name-only', FIRST_COMMIT).trim(), 'README.md')
    const other = git('-c', 'user.name=a', '-c', 'user.email=a@b.test', 'commit-tree', '-m', 'Other', `${FIRST_COMMIT}^{tree}`).trim()
    git('update-ref', 'refs/heads/main', other)
    assert.match(push(), /ng refs\/heads\/main /)
    assert.equal(git('rev-parse', 'refs/heads/main').trim(), other)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test("an empty repository gets one push, by the person's token for that knot", async () => {
  const w = world()
  assert.equal(await w.start(), true)
  assert.equal(w.sent.length, 1)
  assert.equal(w.sent[0].url, `${KNOT}/${REPO}/git-receive-pack`)
  assert.equal((w.sent[0].headers as Record<string, string>).authorization, 'Bearer a-token')
  assert.equal(w.tokens[0].get('aud'), AUDIENCE)
  assert.equal(w.tokens[0].get('lxm'), 'org.tangled.git.receivePack')
})

test('a repository with any branch is never pushed to, and no token is asked for', async () => {
  const w = world({ branches: [['draft']] })
  assert.equal(await w.start(), false)
  assert.deepEqual([w.sent.length, w.tokens.length], [0, 0])
})

test('a push refused because another tab was first is not a failure', async () => {
  const w = world({ branches: [[], ['main']], answer: () => new Response('000eunpack ok\n0000ng refs/heads/main stale\n0000') })
  assert.equal(await w.start(), false)
})

test('a refused push says why', async () => {
  await assert.rejects(world({ answer: () => new Response('000eunpack ok\n0000ng refs/heads/main not allowed\n0000') }).start(), /knot\.test answered 200: not allowed\./)
  await assert.rejects(world({ answer: () => new Response('no', { status: 403 }) }).start(), /knot\.test answered 403\./)
})
