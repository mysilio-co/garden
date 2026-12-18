/** Asks each server, by its https name, one question that only a working one answers. Prints a line each; exit 1 if any is not ready. */
import fs from 'node:fs'

const accounts = fs.existsSync('/shared/accounts.json') ? JSON.parse(fs.readFileSync('/shared/accounts.json', 'utf8')) : {}
const ids = { alice: 'none', starter: 'none', ...accounts }
const CHECKS = [
  ['accounts', 'https://pds.garden-test.internal/xrpc/com.atproto.identity.resolveHandle?handle=alice.test', (b) => b.did === accounts.alice],
  ['directory', `https://plc.garden-test.internal/${accounts.alice}`, (b) => b.id === accounts.alice],
  ['knot', `https://knot.garden-test.internal/xrpc/org.tangled.git.getBranch?repo=${accounts.starter}&name=main`, (b) => !!b.hash],
  ['relay', 'https://relay.garden-test.internal/stats', (b) => !!b],
  ['merge server', `https://mirror.garden-test.internal/xrpc/org.tangled.temp.git.listBranches?repo=${accounts.starter}`, (b) => JSON.stringify(b).includes('main')],
  ['API', `https://api.garden-test.internal/xrpc/org.tangled.temp.git.listBranches?repo=${accounts.starter}`, (b) => JSON.stringify(b).includes('main')],
  ['Garden', 'https://garden-test.internal/ready', (b, t) => t === 'ready\n'],
]
const results = await Promise.all(CHECKS.map(async ([name, url, good]) => {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(5000) })
    const text = await r.text()
    let body = null
    try { body = JSON.parse(text) } catch {}
    return [name, r.ok && good(body ?? {}, text) ? 'ready' : `not ready: ${r.status} ${text.slice(0, 160).replace(/\s+/g, ' ')}`]
  } catch (e) { return [name, `not ready: ${e.cause?.message ?? e.message}`] }
}))
for (const [name, state] of results) console.log(`${name.padEnd(14)}${state}`)
process.exitCode = results.every(([, s]) => s === 'ready') ? 0 : 1
