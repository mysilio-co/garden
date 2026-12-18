/**
 * The identity directory (port 2582), the account server (port 2583), two accounts and the starter repository.
 * alice.test is the person and agents.test is the agent. All of it is new at each start and goes when the pod stops.
 */
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { Secp256k1Keypair } from '@atproto/crypto'
import { PDS, envToCfg, envToSecrets, readEnv } from '@atproto/pds'

const { Database, PlcServer } = createRequire(import.meta.url)('@did-plc/server')
const KNOT = 'https://knot.garden-test.internal'
const KNOT_AUDIENCE = 'did:web:knot.garden-test.internal#tangled_knot'
const password = fs.readFileSync('/shared/password', 'utf8')

await PlcServer.create({ db: Database.mock(), port: 2582 }).start()
const rotation = await Secp256k1Keypair.create({ exportable: true })
const env = Object.assign(readEnv(), {
  port: 2583, hostname: 'pds.garden-test.internal', inviteRequired: false, dataDirectory: '/data', blobstoreDiskLocation: '/data/blobs',
  didPlcUrl: 'https://plc.garden-test.internal', serviceHandleDomains: ['.test'], disableSsrfProtection: true, crawlers: [],
  jwtSecret: crypto.randomBytes(16).toString('hex'), adminPassword: crypto.randomBytes(16).toString('hex'),
  plcRotationKeyK256PrivateKeyHex: Buffer.from(await rotation.export()).toString('hex'),
})
fs.mkdirSync('/data/blobs', { recursive: true })
await (await PDS.create(envToCfg(env), envToSecrets(env))).start()

async function until(what, act) {
  const end = Date.now() + 120000
  for (;;) {
    try { return await act() } catch (e) {
      if (Date.now() > end) throw new Error(`${what}: ${e.cause?.message ?? e.stderr ?? e.message}`)
      await new Promise((r) => setTimeout(r, 300))
    }
  }
}
async function call(base, nsid, body, token) {
  const r = await fetch(`${base}/xrpc/${nsid}`, {
    method: body ? 'POST' : 'GET', headers: { ...(body && { 'content-type': 'application/json' }), ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`${nsid}: ${r.status} ${data.error ?? ''} ${data.message ?? ''}`)
  return data
}
const account = (handle) => until(handle, () => call('http://127.0.0.1:2583', 'com.atproto.server.createAccount', { handle, email: `${handle}@example.invalid`, password }))
const alice = await account('alice.test')
const agents = await account('agents.test')
const record = (who, collection, rkey, value) => call('http://127.0.0.1:2583', 'com.atproto.repo.createRecord', { repo: who.did, collection, rkey, record: { $type: collection, createdAt: new Date().toISOString(), ...value } }, who.accessJwt)
await record(agents, 'org.tangled.key.sshKey', undefined, { name: 'test', publicKey: fs.readFileSync('/shared/agents_ssh.pub', 'utf8').trim() })
console.log(`accounts: alice.test ${alice.did}, agents.test ${agents.did}`)

const aud = encodeURIComponent(KNOT_AUDIENCE)
const starter = await until('the starter repository', async () => {
  const { token } = await call('http://127.0.0.1:2583', `com.atproto.server.getServiceAuth?aud=${aud}&lxm=org.tangled.repo.createRepo&exp=${Math.floor(Date.now() / 1000) + 60}`, null, agents.accessJwt)
  return (await call(KNOT, 'org.tangled.repo.createRepo', { name: 'garden-starter', createdAt: new Date().toISOString(), defaultBranch: 'main' }, token)).did
})
await record(agents, 'org.tangled.repo.declaration', 'garden-starter', { repo: starter })
const work = fs.mkdtempSync('/tmp/starter-')
const git = (...args) => execFileSync('git', ['-c', 'user.name=agents.test', '-c', 'user.email=agents.test', ...args], {
  cwd: work, stdio: ['ignore', 'ignore', 'pipe'],
  env: { PATH: process.env.PATH, HOME: work, GIT_SSH_COMMAND: 'ssh -i /shared/agents_ssh -o IdentitiesOnly=yes -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR' },
})
fs.writeFileSync(`${work}/README.md`, 'A starting point for a website made with Garden.\n')
git('init', '-q', '-b', 'main')
git('add', 'README.md')
git('commit', '-q', '-m', 'Start')
await until('the starter push', async () => git('push', '-q', `git@knot.garden-test.internal:${starter}`, 'main'))
fs.writeFileSync('/shared/starter', starter)
fs.writeFileSync('/shared/accounts.json', JSON.stringify({ alice: alice.did, agents: agents.did, starter }))
console.log(`starter repository: ${starter}`)
