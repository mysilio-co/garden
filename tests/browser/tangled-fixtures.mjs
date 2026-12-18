/**
 * Tangled, answered locally for the harness: two repositories declared in the harness account, one identity
 * directory and one knot. `serveTangled(context)` answers every request to them and returns the list of
 * requests seen; `declareRepositories(page)` puts the declarations in the harness account.
 */
export const OWNER = 'did:plc:harnessharnessharnessxx'
export const PLC = 'https://plc.directory'
export const KNOT = 'https://knot.harness.test'
export const SITE = { name: 'site', repoDid: 'did:plc:harnesssiterepositoryxx' }
export const DISPUTED = { name: 'borrowed', repoDid: 'did:plc:harnessborrowedrepositor' }
export const OTHER_OWNER = 'did:plc:someoneelsesomeoneelsexx'
export const AGENT = 'did:plc:harnessagentagentagentxx'
export const FORK = { name: 'site', repoDid: 'did:plc:harnessforkforkforkforkx' }

const signature = (name, when) => ({ name, email: `${name.toLowerCase()}@example.test`, when })
export const COMMITS = [
  { hash: 'c0ffee0000000000000000000000000000000002', message: 'Write the about page\n\nWith a longer body.', author: signature('Fern', '2026-12-15T10:00:00Z'), committer: signature('Fern', '2026-12-15T10:00:00Z') },
  { hash: 'c0ffee0000000000000000000000000000000001', message: 'Start the site', author: signature('Fern', '2026-12-01T09:00:00Z'), committer: signature('Fern', '2026-12-01T09:00:00Z') },
]
const DRAFT_COMMIT = { hash: 'd4af700000000000000000000000000000000003', message: 'Try a new header', author: signature('Moss', '2026-12-16T08:00:00Z') }

const FOLDER = '0040000'
const FILE = '0100644'
const TREES = {
  main: {
    '': [
      { name: 'src', mode: FOLDER, size: 0, lastCommit: COMMITS[0] },
      { name: 'README.md', mode: FILE, size: 31, lastCommit: COMMITS[1] },
      { name: 'logo.png', mode: FILE, size: 68, lastCommit: COMMITS[1] },
      { name: 'font.woff2', mode: FILE, size: 6, lastCommit: COMMITS[1] },
    ],
    src: [{ name: 'about.md', mode: FILE, size: 26, lastCommit: COMMITS[0] }],
  },
  draft: {
    '': [
      { name: 'about', mode: FOLDER, size: 0, lastCommit: DRAFT_COMMIT },
      { name: 'README.md', mode: FILE, size: 20, lastCommit: DRAFT_COMMIT },
      { name: 'index.html', mode: FILE, size: 400, lastCommit: DRAFT_COMMIT },
      { name: 'site.css', mode: FILE, size: 300, lastCommit: DRAFT_COMMIT },
      { name: 'logo.png', mode: FILE, size: 68, lastCommit: DRAFT_COMMIT },
    ],
    about: [{ name: 'index.html', mode: FILE, size: 200, lastCommit: DRAFT_COMMIT }],
  },
}
const REFS = { [DRAFT_COMMIT.hash]: 'draft', [COMMITS[0].hash]: 'main' }
export const oid = (hash) => ({ $type: 'org.tangled.git.oid', oid: hash })
export const PROPOSED = { key: '3', ticket: `at://${SITE.repoDid}/org.tangled.track.ticket/3`, head: DRAFT_COMMIT.hash, base: COMMITS[0].hash, sourceRepo: FORK.repoDid }
const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNk+M8AAAMBAQAY3Y2wAAAAAElFTkSuQmCC'
export const BLOBS = {
  main: {
    'README.md': '# Site\n\nThe harness site.\n',
    'src/about.md': 'About the harness site.\n',
    'logo.png': Buffer.from(PNG_1PX, 'base64'),
    'font.woff2': Buffer.from([0, 1, 2, 3, 4, 5]),
  },
  draft: {
    'README.md': '# Draft header\n',
    'index.html': '<!doctype html><html><head><title>Field notes</title><link rel="stylesheet" href="site.css"><script>document.title = "ran"</script></head><body><header><img src="logo.png" alt="" width="48" height="48"><h1>Field notes</h1><nav><a href="about/">About</a> <a href="https://example.org/">Elsewhere</a></nav></header><main><h2>Walk on the ridge</h2><p>Cold morning. The creek is running again.</p><img src="https://example.org/tracker.png" alt=""></main></body></html>',
    'site.css': 'body{margin:0;font:18px/1.5 Georgia,serif;background:#f4e6cf;color:#2b2b2b}header{display:flex;gap:16px;align-items:center;padding:32px 40px;background:#b5652b;color:#fff}header h1{margin:0}nav a{color:#fff;margin-right:12px}main{padding:24px 40px}main h2{color:#8a4b2a}',
    'logo.png': Buffer.from(PNG_1PX, 'base64'),
    'about/index.html': '<!doctype html><html><head><link rel="stylesheet" href="../site.css"></head><body><main><h2>About</h2><p>Walks, by season.</p></main></body></html>',
  },
}

const ticket = (n, title, state, createdAt, extra = {}) => ({
  uri: `at://${SITE.repoDid}/org.tangled.track.ticket/${n}`, cid: `bafyticket${n}`,
  value: { $type: 'org.tangled.track.ticket', title: { $type: 'org.tangled.markup.markdown#inline', text: title }, body: { $type: 'org.tangled.markup.markdown', text: `The text of ${title.toLowerCase()}.` }, state, createdAt, 'x-tngl-editor': OWNER, ...extra },
})
export const ISSUES = [
  ticket('1', 'Fix the footer', 'closed', '2026-12-02T00:00:00Z'),
  ticket('2', 'Add an about page', 'open', '2026-12-10T00:00:00Z'),
  ticket('3', 'Merge the new header', 'open', '2026-12-12T00:00:00Z', { targetBranch: 'main' }),
  ticket('10', 'Show the reading list', 'open', '2026-12-14T00:00:00Z'),
]

const didDoc = (did, services) => ({ '@context': ['https://www.w3.org/ns/did/v1'], id: did, alsoKnownAs: [], service: services })
const knotServices = [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: KNOT }, { id: '#tangled_knot', type: 'TangledKnot', serviceEndpoint: KNOT }]
const DIDS = { [SITE.repoDid]: didDoc(SITE.repoDid, knotServices), [DISPUTED.repoDid]: didDoc(DISPUTED.repoDid, knotServices), [FORK.repoDid]: didDoc(FORK.repoDid, knotServices) }
const MANIFESTS = {
  [SITE.repoDid]: { $type: 'org.tangled.repo.manifest', description: 'The harness site', declaration: { owner: OWNER, name: SITE.name } },
  [DISPUTED.repoDid]: { $type: 'org.tangled.repo.manifest', description: 'Someone else’s', declaration: { owner: OTHER_OWNER, name: DISPUTED.name } },
  [FORK.repoDid]: { $type: 'org.tangled.repo.manifest', description: 'The agent’s copy', declaration: { owner: AGENT, name: FORK.name } },
}

const cors = { 'access-control-allow-origin': '*' }
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) })
const xrpcError = (route, error, status = 400) => json(route, { error, message: error }, status)

/** Answers the identity directory and the knot; `options.knotDown` makes the knot unreachable, `options.agentHandle` gives the agent a DID document with that handle, which the handle resolver answers with the agent's DID unless `options.handleDids` maps it elsewhere. Returns the requests seen. */
export async function serveTangled(context, options = {}) {
  const seen = []
  await context.route(`${PLC}/**`, (route) => {
    seen.push({ method: route.request().method(), url: route.request().url() })
    const did = decodeURIComponent(new URL(route.request().url()).pathname.slice(1))
    const doc = DIDS[did] ?? (did === AGENT && options.agentHandle ? { ...didDoc(AGENT, []), alsoKnownAs: [`at://${options.agentHandle}`] } : null)
    return doc ? route.fulfill({ status: 200, contentType: 'application/did+ld+json', headers: cors, body: JSON.stringify(doc) }) : json(route, { message: `DID not registered: ${did}` }, 404)
  })
  await context.route('https://bsky.social/xrpc/com.atproto.identity.resolveHandle?*', (route) => {
    seen.push({ method: route.request().method(), url: route.request().url() })
    const handle = new URL(route.request().url()).searchParams.get('handle')
    const did = options.handleDids?.[handle] ?? (handle && handle === options.agentHandle ? AGENT : null)
    return did ? json(route, { did }) : xrpcError(route, 'InvalidRequest')
  })
  await context.route(`${KNOT}/**`, (route) => {
    seen.push({ method: route.request().method(), url: route.request().url() })
    if (options.knotDown) return route.abort('connectionrefused')
    const url = new URL(route.request().url())
    const q = url.searchParams
    const method = url.pathname.replace('/xrpc/', '')
    const repo = q.get('repo')
    if (method === 'org.tangled.repo.listRecordVersions') return json(route, { uri: q.get('uri'), versions: [{ cid: 'bafyversion', changeId: 'chg', editor: options.ticketEditor ?? AGENT, createdAt: '2026-12-16T08:00:00Z' }] })
    if (!MANIFESTS[repo]) return xrpcError(route, 'RepoNotFound')
    const ref = q.get('ref') === 'HEAD' || !q.get('ref') ? 'main' : REFS[q.get('ref')] ?? q.get('ref')
    switch (method) {
      case 'com.atproto.repo.getRecord':
        if (q.get('collection') === 'org.tangled.repo.manifest') return json(route, { uri: `at://${repo}/org.tangled.repo.manifest/self`, value: MANIFESTS[repo] })
        if (q.get('collection') === 'org.tangled.track.ticket') {
          const t = ISSUES.find((i) => i.uri.endsWith(`/${q.get('rkey')}`))
          return t ? json(route, t) : xrpcError(route, 'RecordNotFound')
        }
        return xrpcError(route, 'RecordNotFound')
      case 'com.atproto.repo.listRecords':
        if (q.get('collection') === 'org.tangled.review.patch') return q.get('cursor') ? json(route, { records: [] }) : json(route, { records: options.noProposal ? [] : [{ uri: `at://${SITE.repoDid}/org.tangled.review.patch/bafypatch1`, cid: 'bafypatch1', value: { $type: 'org.tangled.review.patch', ticket: PROPOSED.key, base: oid(PROPOSED.base), head: oid(PROPOSED.head), source: { repo: options.patchSource ?? FORK.repoDid, branch: 'draft' }, createdAt: '2026-12-16T08:00:00Z' } }] })
        if (q.get('collection') !== 'org.tangled.track.ticket') return json(route, { records: [] })
        return q.get('cursor') ? json(route, { records: [] }) : json(route, { records: ISSUES, cursor: '10' })
      case 'org.tangled.git.getBranch':
        return q.get('name') === 'main' ? json(route, { name: 'main', hash: COMMITS[0].hash, message: COMMITS[0].message, author: COMMITS[0].author, totalCommits: 2 }) : xrpcError(route, 'BranchNotFound')
      case 'org.tangled.git.listBranches':
        return json(route, { branches: [{ name: 'draft', oid: DRAFT_COMMIT.hash }, { name: 'main', oid: COMMITS[0].hash }], total: 2, defaultBranch: 'main' })
      case 'org.tangled.git.listCommits':
        return TREES[ref] ? json(route, { commits: ref === 'main' ? COMMITS.slice(0, Number(q.get('limit') ?? 50)) : [DRAFT_COMMIT] }) : xrpcError(route, 'RefNotFound')
      case 'org.tangled.git.getTree': {
        const entries = TREES[ref]?.[q.get('path') ?? '']
        if (!TREES[ref]) return xrpcError(route, 'RefNotFound')
        return entries ? json(route, { entries, lastCommit: ref === 'main' ? COMMITS[0] : DRAFT_COMMIT }) : xrpcError(route, 'PathNotFound')
      }
      case 'org.tangled.git.getBlob': {
        const body = BLOBS[ref]?.[q.get('path')]
        return body === undefined ? xrpcError(route, 'FileNotFound') : route.fulfill({ status: 200, contentType: 'application/octet-stream', headers: cors, body })
      }
      default:
        return xrpcError(route, 'MethodNotImplemented', 501)
    }
  })
  return seen
}

/** Declares the two repositories in the harness account, as Tangled's web app would. Call on the harness page. */
export async function declareRepositories(page) {
  await page.evaluate(({ owner, repos }) => {
    for (const r of repos) {
      const uri = `at://${owner}/org.tangled.repo.declaration/${r.name}`
      window.harnessRepo.set(uri, { uri, value: { $type: 'org.tangled.repo.declaration', repo: r.repoDid, createdAt: '2026-12-01T00:00:00Z' } })
    }
    window.harnessKeep()
  }, { owner: OWNER, repos: [SITE, DISPUTED] })
}

export const HOSTED_KNOT = 'https://knot1.tangled.sh'
export const HOSTED_SPINDLE = 'https://spindle.tangled.network'
export const NEW_REPO_DID = 'did:plc:harnessnewrepositoryxxx'

/** Answers the hosted knot's createRepo (`options.createFails` refuses it) and deleteRepo, and records anything sent to the hosted spindle; a repository it makes resolves through the identity directory. Returns the requests seen, with their bodies and authorization. */
export async function serveHostedTangled(context, options = {}) {
  const seen = []
  const made = new Map()
  const empty = new Set()
  if (options.emptyRepository) {
    made.set(NEW_REPO_DID, options.emptyRepository)
    empty.add(NEW_REPO_DID)
    DIDS[NEW_REPO_DID] = didDoc(NEW_REPO_DID, [{ id: '#tangled_knot', type: 'TangledKnot', serviceEndpoint: HOSTED_KNOT }])
  }
  const record = (route) => {
    const req = route.request()
    const entry = { method: req.method(), url: req.url(), authorization: req.headers().authorization ?? null, body: !req.postData() ? null : /json/.test(req.headers()['content-type'] ?? '') ? JSON.parse(req.postData()) : req.postDataBuffer().toString('latin1') }
    seen.push(entry)
    return entry
  }
  await context.route(`${HOSTED_KNOT}/**`, (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST' } })
    const entry = record(route)
    const method = new URL(entry.url).pathname.replace('/xrpc/', '')
    if (method === 'org.tangled.repo.createRepo') {
      if (options.createFails) return xrpcError(route, 'InvalidRequest')
      made.set(NEW_REPO_DID, entry.body.name)
      DIDS[NEW_REPO_DID] = didDoc(NEW_REPO_DID, [{ id: '#tangled_knot', type: 'TangledKnot', serviceEndpoint: HOSTED_KNOT }])
      return json(route, { did: NEW_REPO_DID, key: 'zHarnessKey' })
    }
    const pushed = /^\/(did:[^/]+)\/git-receive-pack$/.exec(decodeURIComponent(method))?.[1]
    if (pushed) {
      if (options.pushRefused) return route.fulfill({ status: 403, headers: cors, body: 'push denied' })
      empty.delete(pushed)
      return route.fulfill({ status: 200, contentType: 'application/x-git-receive-pack-result', headers: cors, body: '000eunpack ok\n0018ok refs/heads/main\n0000' })
    }
    if (method === 'org.tangled.git.listBranches') {
      const names = empty.has(new URL(entry.url).searchParams.get('repo')) ? [] : ['main']
      return json(route, { branches: names.map((name) => ({ name })), total: names.length, defaultBranch: 'main' })
    }
    if (method === 'org.tangled.repo.deleteRepo') { made.delete(entry.body.repo); return json(route, {}) }
    const repo = new URL(entry.url).searchParams.get('repo')
    if (method === 'com.atproto.repo.getRecord' && made.has(repo)) return json(route, { uri: `at://${repo}/org.tangled.repo.manifest/self`, value: { $type: 'org.tangled.repo.manifest', description: '', declaration: { owner: OWNER, name: made.get(repo) } } })
    if (method === 'com.atproto.repo.listRecords') return json(route, { records: [] })
    return xrpcError(route, 'RepoNotFound')
  })
  await context.route(`${HOSTED_SPINDLE}/**`, (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST' } })
    record(route)
    return json(route, {})
  })
  return seen
}

export const TANGLED_API = 'https://api.tangled.org'

/** Answers Tangled's merge call at api.tangled.org (`options.mergeFails` refuses it) and returns the requests seen, with their bodies and authorization. */
export async function serveTangledApi(context, options = {}) {
  const seen = []
  await context.route(`${TANGLED_API}/**`, (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST' } })
    seen.push({ url: req.url(), authorization: req.headers().authorization ?? null, body: req.postData() ? JSON.parse(req.postData()) : null })
    return options.mergeFails ? xrpcError(route, 'MergeConflict', 409) : json(route, {})
  })
  return seen
}
