import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRepository, mergeChange, repositoryNameProblem, serviceDidForHost, type Poster, type Signer } from '@/lib/tangled-write'

const OWNER = 'did:plc:ownerownerownerownerowne'
const NEW = 'did:plc:newrepositorynewreposito'
const KNOT = 'https://knot.example.test'
const SPINDLE = 'https://spindle.example.test'
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function signer(declarationStatus = 200) {
  const calls: { path: string; body: unknown }[] = []
  const s: Signer = {
    did: OWNER,
    async fetchHandler(path, init) {
      calls.push({ path, body: init.body ? JSON.parse(String(init.body)) : null })
      if (path.includes('getServiceAuth')) { const q = new URL(path, 'http://x').searchParams; return json({ token: `t ${q.get('aud')} ${q.get('lxm')}` }) }
      if (path.includes('createRecord')) return declarationStatus === 200 ? json({ uri: 'at://x', cid: 'c' }) : json({ error: 'InvalidRequest', message: 'Record already exists' }, declarationStatus)
      return json({})
    },
  }
  return { s, calls }
}

function poster() {
  const posts: { url: string; auth: string; body: Record<string, unknown> }[] = []
  const post: Poster = async (url, init) => {
    const body = JSON.parse(String(init.body))
    posts.push({ url, auth: new Headers(init.headers).get('authorization') ?? '', body })
    if (url.endsWith('createRepo')) return json({ did: NEW, key: 'z' })
    return json({})
  }
  return { post, posts }
}

test("a repository name follows Tangled's rules", () => {
  for (const ok of ['iandavis.id', 'site', 'a_b-c.d']) assert.equal(repositoryNameProblem(ok), null, ok)
  for (const bad of ['', 'a/b', 'a..b', 'a.', 'self', 'x.git', 'a b', 'x'.repeat(101)]) assert.notEqual(repositoryNameProblem(bad), null, bad)
})

test('a service DID is the host as did:web, a port encoded', () => {
  assert.equal(serviceDidForHost('https://knot1.tangled.sh'), 'did:web:knot1.tangled.sh')
  assert.equal(serviceDidForHost('http://localhost:2583/'), 'did:web:localhost%3A2583')
})

test('a new repository is made on the knot with the spindle, by a token for that call, then declared in the account under its name', async () => {
  const { s, calls } = signer()
  const { post, posts } = poster()
  const made = await createRepository(s, { name: 'Site.one', description: ' Mine ' }, post, KNOT, SPINDLE, 'did:web:knot.example.test#tangled_knot')
  assert.deepEqual(made, { name: 'Site.one', repoDid: NEW })
  assert.equal(posts[0].url, `${KNOT}/xrpc/org.tangled.repo.createRepo`)
  assert.equal(posts[0].auth, 'Bearer t did:web:knot.example.test#tangled_knot org.tangled.repo.createRepo')
  assert.deepEqual({ ...posts[0].body, createdAt: 'x' }, { name: 'Site.one', createdAt: 'x', spindle: 'did:web:spindle.example.test', defaultBranch: 'main', description: 'Mine' })
  const declared = calls.find((c) => c.path.includes('createRecord'))?.body as Record<string, unknown>
  assert.deepEqual({ ...declared, record: { ...(declared.record as object), createdAt: 'x' } },
    { repo: OWNER, collection: 'org.tangled.repo.declaration', rkey: 'site.one', record: { $type: 'org.tangled.repo.declaration', repo: NEW, createdAt: 'x' } })
})

test('a new repository given a starter is cloned from it on the knot, so it starts with a commit on main', async () => {
  const { s } = signer()
  const { post, posts } = poster()
  await createRepository(s, { name: 'site', source: 'did:plc:starterstarterstarterst' }, post, KNOT, SPINDLE)
  assert.deepEqual(posts[0].body.source, { $type: 'org.tangled.repo.defs#sourceTangled', did: 'did:plc:starterstarterstarterst' })
  assert.equal(posts[0].body.defaultBranch, 'main')
  await createRepository(s, { name: 'other', source: null }, post, KNOT, SPINDLE)
  assert.equal('source' in posts[1].body, false)
})

test('when the account refuses the declaration, the repository stays on the knot, named in the error, and nothing is deleted', async () => {
  const { s } = signer(400)
  const { post, posts } = poster()
  await assert.rejects(createRepository(s, { name: 'site' }, post, KNOT, SPINDLE), /^Error: site is on knot\.example\.test but not declared in your account: .*Record already exists/)
  assert.deepEqual(posts.map((p) => p.url.split('/').pop()), ['org.tangled.repo.createRepo'])
})

test('Approve merges exactly the shown version into the branch head that was read, by a push token for the hosted knot', async () => {
  const { s } = signer()
  const { post, posts } = poster()
  await mergeChange(s, { targetRepo: 'did:plc:target', targetBranch: 'main', targetCommit: 'base1', sourceRepo: 'did:plc:fork', sourceCommit: 'head1', message: 'Deeper rust' }, post, 'https://api.example.test', 'did:web:knot.example.test#tangled_knot')
  assert.equal(posts.length, 1)
  assert.equal(posts[0].url, 'https://api.example.test/xrpc/org.tangled.temp.git.mergeCommit')
  assert.equal(posts[0].auth, 'Bearer t did:web:knot.example.test#tangled_knot org.tangled.git.receivePack')
  assert.deepEqual(posts[0].body, {
    target: { $type: 'org.tangled.temp.git.mergeCommit#target', repo: 'did:plc:target', branch: 'main', commit: 'base1' },
    source: { $type: 'org.tangled.temp.git.mergeCommit#source', repo: 'did:plc:fork', commit: 'head1' },
    style: { $type: 'org.tangled.temp.git.mergeCommit#mergeStyleMerge', commit: { message: 'Deeper rust' } },
  })
})

test('a busy knot is asked again with a new token each time, and not once the person has cancelled', async () => {
  let given = 0
  const s: Signer = { did: OWNER, fetchHandler: async (path) => json(path.includes('getServiceAuth') ? { token: `t${++given}` } : {}) }
  const asked: (string | null)[] = []
  const busyOnce: Poster = async (_, init) => {
    asked.push(new Headers(init.headers).get('authorization'))
    return asked.length === 1 ? json({ error: 'RateLimitExceeded' }, 429) : json({ did: NEW })
  }
  assert.equal((await createRepository(s, { name: 'site' }, busyOnce, KNOT, SPINDLE)).repoDid, NEW)
  assert.deepEqual(asked, ['Bearer t1', 'Bearer t2'])
  const cancel = new AbortController()
  let asks = 0
  const busy: Poster = async () => { asks++; setTimeout(() => cancel.abort(), 10); return json({ error: 'RateLimitExceeded', message: 'busy' }, 429) }
  await assert.rejects(createRepository(s, { name: 'site', signal: cancel.signal }, busy, KNOT, SPINDLE), /busy/)
  assert.equal(asks, 1)
})
