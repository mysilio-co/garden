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
    '': [{ name: 'README.md', mode: FILE, size: 20, lastCommit: DRAFT_COMMIT }],
  },
}
const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNk+M8AAAMBAQAY3Y2wAAAAAElFTkSuQmCC'
export const BLOBS = {
  main: {
    'README.md': '# Site\n\nThe harness site.\n',
    'src/about.md': 'About the harness site.\n',
    'logo.png': Buffer.from(PNG_1PX, 'base64'),
    'font.woff2': Buffer.from([0, 1, 2, 3, 4, 5]),
  },
  draft: { 'README.md': '# Draft header\n' },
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
const DIDS = { [SITE.repoDid]: didDoc(SITE.repoDid, knotServices), [DISPUTED.repoDid]: didDoc(DISPUTED.repoDid, knotServices) }
const MANIFESTS = {
  [SITE.repoDid]: { $type: 'org.tangled.repo.manifest', description: 'The harness site', declaration: { owner: OWNER, name: SITE.name } },
  [DISPUTED.repoDid]: { $type: 'org.tangled.repo.manifest', description: 'Someone else’s', declaration: { owner: OTHER_OWNER, name: DISPUTED.name } },
}

const cors = { 'access-control-allow-origin': '*' }
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) })
const xrpcError = (route, error, status = 400) => json(route, { error, message: error }, status)

/** Answers the identity directory and the knot; `options.knotDown` makes the knot unreachable. Returns the requests seen. */
export async function serveTangled(context, options = {}) {
  const seen = []
  await context.route(`${PLC}/**`, (route) => {
    seen.push({ method: route.request().method(), url: route.request().url() })
    const did = decodeURIComponent(new URL(route.request().url()).pathname.slice(1))
    return DIDS[did] ? route.fulfill({ status: 200, contentType: 'application/did+ld+json', headers: cors, body: JSON.stringify(DIDS[did]) }) : json(route, { message: `DID not registered: ${did}` }, 404)
  })
  await context.route(`${KNOT}/**`, (route) => {
    seen.push({ method: route.request().method(), url: route.request().url() })
    if (options.knotDown) return route.abort('connectionrefused')
    const url = new URL(route.request().url())
    const q = url.searchParams
    const method = url.pathname.replace('/xrpc/', '')
    const repo = q.get('repo')
    if (!MANIFESTS[repo]) return xrpcError(route, 'RepoNotFound')
    const ref = q.get('ref') === 'HEAD' || !q.get('ref') ? 'main' : q.get('ref')
    switch (method) {
      case 'com.atproto.repo.getRecord':
        if (q.get('collection') === 'org.tangled.repo.manifest') return json(route, { uri: `at://${repo}/org.tangled.repo.manifest/self`, value: MANIFESTS[repo] })
        if (q.get('collection') === 'org.tangled.track.ticket') {
          const t = ISSUES.find((i) => i.uri.endsWith(`/${q.get('rkey')}`))
          return t ? json(route, t) : xrpcError(route, 'RecordNotFound')
        }
        return xrpcError(route, 'RecordNotFound')
      case 'com.atproto.repo.listRecords':
        if (q.get('collection') !== 'org.tangled.track.ticket') return json(route, { records: [] })
        return q.get('cursor') ? json(route, { records: [] }) : json(route, { records: ISSUES, cursor: '10' })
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
