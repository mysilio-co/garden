import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const TICKET = 'org.tangled.track.ticket'
const PATCH = 'org.tangled.review.patch'
const DECLARATION = 'org.tangled.repo.declaration'
const MANIFEST = 'org.tangled.repo.manifest'
const CREATE = 'com.atproto.repo.createRecord'
const ERASE = 'com.atproto.repo.deleteRecord'
const PUT = 'com.atproto.repo.putRecord'
const SUBMIT = 'org.tangled.review.submitPatch'
const MAIN = 'main'

const SETTINGS = ['AGENT_DID', 'AGENT_NAME', 'AGENT_SSH_KEY', 'AGENT_PUSH_PREFIX', 'PLC_DIRECTORY', 'HOSTED_KNOT', 'PDS']

export function fromEnvironment(given = process.env) {
  const missing = SETTINGS.filter((name) => !given[name])
  if (missing.length) refuse(`not set: ${missing.join(', ')}`)
  const knot = new URL(given.HOSTED_KNOT)
  return {
    agentsDid: given.AGENT_DID,
    agentsName: given.AGENT_NAME,
    plc: given.PLC_DIRECTORY,
    knot: knot.origin,
    knotAudience: `did:web:${knot.host.replace(/:/g, '%3A')}#tangled_knot`,
    trusted: (pds) => new URL(pds).origin === new URL(given.PDS).origin,
    pullFrom: (did) => `${knot.origin}/${did}`,
    pushTo: (did) => `${given.AGENT_PUSH_PREFIX}${did}`,
    ssh: `ssh -i '${given.AGENT_SSH_KEY}' -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=accept-new`,
    certificates: given.NODE_EXTRA_CA_CERTS,
  }
}

class Refused extends Error {}
const refuse = (why) => { throw new Refused(why) }

async function call(base, method, nsid, { params, body, headers = {} } = {}) {
  const url = new URL(`/xrpc/${nsid}`, base)
  for (const [name, value] of Object.entries(params ?? {})) if (value !== undefined) url.searchParams.set(name, value)
  const res = await fetch(url, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body && JSON.stringify(body) })
  return { status: res.status, data: (await res.json().catch(() => null)) ?? {} }
}

const BUSY_WAITS_MS = [1000, 2000, 4000, 8000]
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
async function callKnot(...request) {
  for (const ms of BUSY_WAITS_MS) {
    const r = await call(...request)
    if (r.status !== 429) return r
    await wait(ms)
  }
  return call(...request)
}

const failure = (r) => `${r.status} ${r.data.error ?? ''} ${r.data.message ?? ''}`.trim()

async function pdsOf(plc, did) {
  const res = await fetch(new URL(`/${did}`, plc))
  if (res.status !== 200) return null
  return ((await res.json()).service ?? []).find((s) => String(s.id).endsWith('#atproto_pds'))?.serviceEndpoint ?? null
}

export function siteFiles(dir) {
  const found = []
  const walk = (at) => {
    for (const e of fs.readdirSync(path.join(dir, at), { withFileTypes: true })) {
      const rel = at ? `${at}/${e.name}` : e.name
      if (['.git', '.tangled'].includes(e.name.toLowerCase())) refuse(`${rel} may not be part of a change`)
      if (e.isDirectory()) walk(rel)
      else if (e.isFile()) found.push(rel)
      else refuse(`${rel} is neither a file nor a folder`)
    }
  }
  walk('')
  return found.sort()
}

function gitIn(cwd, env) {
  const clean = { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: env.ssh, ...(env.certificates ? { GIT_SSL_CAINFO: env.certificates } : {}),
    GIT_AUTHOR_NAME: env.agentsName, GIT_AUTHOR_EMAIL: env.agentsName, GIT_COMMITTER_NAME: env.agentsName, GIT_COMMITTER_EMAIL: env.agentsName }
  return (...args) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', '-c', 'core.symlinks=false', ...args], { cwd, env: clean, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000 }).trim()
}

async function knotRead(env, nsid, params) {
  const r = await callKnot(env.knot, 'GET', nsid, { params })
  return r.status === 200 ? r.data : refuse(`${nsid} answered ${failure(r)}`)
}

async function listAll(env, repo, collection) {
  const out = []
  let cursor
  for (let page = 0; page < 50; page++) {
    const body = await knotRead(env, 'com.atproto.repo.listRecords', { repo, collection, limit: '100', cursor })
    out.push(...(body.records ?? []))
    if (!body.cursor || !body.records?.length) return out
    cursor = body.cursor
  }
  return refuse(`${collection} has more records than this reads`)
}

async function branchHead(env, repo, name) {
  const { hash } = await knotRead(env, 'org.tangled.git.getBranch', { repo, name })
  return /^[0-9a-f]{40,64}$/.test(hash ?? '') ? hash : refuse(`${name} has no version`)
}

const ownerOf = async (env, repo) => (await knotRead(env, 'com.atproto.repo.getRecord', { repo, collection: MANIFEST, rkey: 'self' })).value?.declaration?.owner

async function openRequests(env, site) {
  return (await listAll(env, site, TICKET)).filter((t) => t.value?.targetBranch && (t.value.state ?? 'open') === 'open' && t.value['x-tngl-editor'] === env.agentsDid)
}

async function cloneOf(env, site, work) {
  for (let tries = 0; ; tries++) {
    try { gitIn(work, env)('clone', '-q', '--single-branch', '--branch', MAIN, env.pullFrom(site), 'site'); break } catch (e) {
      if (!/\b429\b/.test(String(e.stderr)) || tries === BUSY_WAITS_MS.length) throw e
      await wait(BUSY_WAITS_MS[tries])
    }
  }
  return gitIn(path.join(work, 'site'), env)
}

async function mergedAmong(env, site, open, at) {
  if (!open.length) return []
  const history = new Set(at('rev-list', 'HEAD').split('\n'))
  const patches = (await listAll(env, site, PATCH)).sort((a, b) => String(a.value?.createdAt).localeCompare(String(b.value?.createdAt)))
  return open.filter((t) => history.has(patches.filter((p) => p.value?.ticket === t.uri.split('/').pop()).at(-1)?.value.head?.oid))
}

async function complete(env, session, site, requests, say) {
  for (const t of requests) {
    const { 'x-tngl-editor': _, ...record } = t.value
    const r = await session.knot(site, PUT, { repo: site, collection: TICKET, rkey: t.uri.split('/').pop(), swapRecord: t.cid, record: { ...record, state: 'completed' } })
    if (r.status !== 200) refuse(`marking ${t.uri} completed: ${failure(r)}`)
    say(`completed: ${t.uri}`)
  }
}

async function signIn(env, passwordFile, say) {
  const pds = await pdsOf(env.plc, env.agentsDid)
  if (!pds || !env.trusted(pds)) refuse("the agent's account is not on the test server; the password was not sent")
  const r = await call(pds, 'POST', 'com.atproto.server.createSession', { body: { identifier: env.agentsDid, password: fs.readFileSync(passwordFile, 'utf8') } })
  if (!r.data.accessJwt) refuse(`sign in: ${failure(r)}`)
  say(`sign in: ${r.status}`)
  const bearer = { authorization: `Bearer ${r.data.accessJwt}` }
  return {
    pds,
    write: (nsid, body) => call(pds, 'POST', nsid, { headers: bearer, body }),
    async knot(audience, nsid, body) {
      const issued = await call(pds, 'GET', 'com.atproto.server.getServiceAuth', { headers: bearer, params: { aud: audience, lxm: nsid, exp: String(Math.floor(Date.now() / 1000) + 60) } })
      if (!issued.data.token) refuse(`service token for ${nsid}: ${failure(issued)}`)
      return callKnot(env.knot, 'POST', nsid, { headers: { authorization: `Bearer ${issued.data.token}` }, body })
    },
    async end() {
      const out = await call(pds, 'POST', 'com.atproto.server.deleteSession', { headers: { authorization: `Bearer ${r.data.refreshJwt}` } })
      say(`sign out: ${out.status === 200 ? 200 : failure(out)}`)
    },
  }
}

async function copyOf(env, session, site, name, say) {
  const declared = await call(session.pds, 'GET', 'com.atproto.repo.getRecord', { params: { repo: env.agentsDid, collection: DECLARATION, rkey: name.toLowerCase() } })
  let copy = declared.status === 200 ? declared.data.value?.repo : null
  if (!copy && declared.data.error !== 'RecordNotFound') refuse(`looking for the copy: ${failure(declared)}`)
  if (copy) say(`copy: ${name} ${copy}`)
  else {
    const createdAt = new Date().toISOString()
    const made = await session.knot(env.knotAudience, 'org.tangled.repo.createRepo', { name, createdAt, defaultBranch: MAIN, source: { $type: 'org.tangled.repo.defs#sourceTangled', did: site } })
    copy = made.data.did
    if (!copy) refuse(`making the copy: ${failure(made)}`)
    say(`copy made: ${name} ${copy}`)
    const r = await session.write(CREATE, { repo: env.agentsDid, collection: DECLARATION, rkey: name.toLowerCase(), record: { $type: DECLARATION, repo: copy, createdAt } })
    if (r.status !== 200) refuse(`the copy ${copy} is made but not declared: ${failure(r)}`)
  }
  if (copy === site) refuse('the copy is the site itself')
  if (await ownerOf(env, copy) !== env.agentsDid) refuse(`${copy} is not the agents' repository`)
  return copy
}

export async function propose({ passwordFile, site, copy: copyName, files: dir, title, send = false, env = fromEnvironment(), say = console.log }) {
  if (!/^did:plc:[a-z0-9]+$/.test(site ?? '')) refuse('the site is named by its did:plc')
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(copyName ?? '')) refuse('the copy needs a plain name')
  if (!title?.trim()) refuse('a title is needed')
  const names = siteFiles(dir)
  if (!names.length) refuse('no files to propose')

  const plc = await fetch(new URL(`/${site}`, env.plc))
  const served = ((await plc.json()).service ?? []).find((s) => String(s.id).endsWith('#tangled_knot'))?.serviceEndpoint
  if (!served || new URL(served).origin !== new URL(env.knot).origin) refuse(`the site is not on ${env.knot}`)
  const owner = await ownerOf(env, site)
  say(`site: ${site}, owner ${owner}`)
  const base = await branchHead(env, site, MAIN)
  const open = await openRequests(env, site)

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'propose-'))
  let session
  try {
    const at = await cloneOf(env, site, work)
    if (at('rev-parse', 'HEAD') !== base) refuse('the site moved while it was read; run it again')
    const merged = await mergedAmong(env, site, open, at)
    const waiting = open.filter((t) => !merged.includes(t))
    if (waiting.length) refuse(`an earlier request is still open: ${waiting.map((t) => t.uri).join(', ')}`)
    if (merged.length) say(`merged already: ${merged.map((t) => t.uri).join(', ')}`)
    const branch = `change-${new Date().toISOString().replace(/[-:.]/g, '').toLowerCase()}`
    at('checkout', '-q', '-b', branch)
    for (const name of names) {
      const to = path.join(work, 'site', name)
      fs.mkdirSync(path.dirname(to), { recursive: true })
      fs.copyFileSync(path.join(dir, name), to)
    }
    at('add', '-A', '-f')
    const changed = at('diff', '--cached', '--name-status')
    if (!changed) refuse('the files are the same as the site')
    say(`changes from ${base}:\n${changed}`)
    at('commit', '-q', '-m', title.trim())
    const head = at('rev-parse', 'HEAD')
    if (!send) { say('not sent: nothing was pushed or written'); return { sent: false, base, head, changed } }

    session = await signIn(env, passwordFile, say)
    await complete(env, session, site, merged, say)
    const copy = await copyOf(env, session, site, copyName, say)
    at('push', '-q', env.pushTo(copy), `HEAD:refs/heads/${branch}`)
    if (await branchHead(env, copy, branch) !== head) refuse('the copy does not show the pushed version')
    say(`pushed: ${branch} ${head}`)
    if (await branchHead(env, site, MAIN) !== base) refuse('the site moved before the request was written; run it again')

    const record = { $type: TICKET, title: { $type: 'org.tangled.markup.markdown#inline', text: title.trim() }, state: 'open', targetBranch: MAIN, createdAt: new Date().toISOString() }
    const ticket = await session.knot(site, CREATE, { repo: site, collection: TICKET, record })
    if (ticket.status !== 200 || !ticket.data.uri) refuse(`the request: ${failure(ticket)}`)
    const key = ticket.data.uri.split('/').pop()
    const patch = await session.knot(site, SUBMIT, { repo: site, patch: { ticket: key, base: { oid: base }, head: { oid: head }, sourceRepo: copy, sourceBranch: branch } })
    if (patch.status !== 200 || !patch.data.uri) {
      const erased = await session.knot(site, ERASE, { repo: site, collection: TICKET, rkey: key, swapRecord: ticket.data.cid })
      refuse(`the change: ${failure(patch)}; its request was ${erased.status === 200 ? 'erased' : `left open (${failure(erased)}): ${ticket.data.uri}`}`)
    }
    const listed = (await listAll(env, site, PATCH)).find((p) => p.uri === patch.data.uri)
    if (listed?.value?.ticket !== key || listed.value.head?.oid !== head || listed.value.source?.repo !== copy) refuse(`written, but the knot lists it otherwise: ${patch.data.uri}`)
    say(`proposed: ${ticket.data.uri}\n  ${patch.data.uri}`)
    return { sent: true, base, head, branch, copy, changed, ticket: ticket.data.uri, patch: patch.data.uri }
  } finally {
    if (session) await session.end()
    fs.rmSync(work, { recursive: true, force: true })
  }
}

export function parse(argv) {
  const out = { send: false }
  const names = { '--password': 'passwordFile', '--site': 'site', '--copy': 'copy', '--files': 'files', '--title': 'title' }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--send') out.send = true
    else if (names[argv[i]] && argv[i + 1] !== undefined) out[names[argv[i]]] = argv[++i]
    else refuse(`unknown or unfinished: ${argv[i]}`)
  }
  if (!out.site || !out.copy || !out.files || !out.title || (out.send && !out.passwordFile)) refuse('needs --site, --copy, --files and --title, and --password with --send')
  return out
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await propose(parse(process.argv.slice(2))) } catch (e) {
    console.error(`refused: ${e instanceof Refused ? e.message : e.stderr ? String(e.stderr).trim() : e.message}`)
    process.exit(1)
  }
}
