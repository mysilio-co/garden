// Builds one publication's static site from the records on its owner's PDS, into a folder, locally.
// It reads public records only (getRecord, listRecords) and writes nothing anywhere but the folder.
// Usage: npm run site -- --pds <https://pds> --repo <did> --publication <rkey> [--out out-site]
import fs from 'node:fs'
import path from 'node:path'
import { buildSite } from '../lib/site.ts'

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback }
const pds = arg('pds'), repo = arg('repo'), rkey = arg('publication'), out = path.resolve(arg('out', 'out-site'))
if (!pds || !repo || !rkey) { console.error('usage: npm run site -- --pds <url> --repo <did> --publication <rkey> [--out dir]'); process.exit(2) }

async function xrpc(method, params) {
  const res = await fetch(`${pds.replace(/\/+$/, '')}/xrpc/${method}?${new URLSearchParams(params)}`)
  if (!res.ok) throw new Error(`${method}: ${res.status} ${await res.text()}`)
  return res.json()
}

const pub = await xrpc('com.atproto.repo.getRecord', { repo, collection: 'site.standard.publication', rkey })
const documents = []
let cursor
do {
  const page = await xrpc('com.atproto.repo.listRecords', { repo, collection: 'site.standard.document', limit: '100', ...(cursor ? { cursor } : {}) })
  documents.push(...page.records.map((r) => ({ uri: r.uri, value: r.value })))
  cursor = page.cursor
} while (cursor)

const files = buildSite({ publication: { uri: pub.uri, value: pub.value }, documents })
// Clear the folder only if a site build made it (it holds the marker below) or it's empty, so a mistyped
// --out never deletes anything else.
const MARK = '.garden-site'
if (fs.existsSync(out)) {
  const entries = fs.readdirSync(out)
  if (entries.length && !entries.includes(MARK)) { console.error(`refusing to clear ${out}: it isn't empty and wasn't made by npm run site`); process.exit(2) }
  fs.rmSync(out, { recursive: true, force: true })
}
fs.mkdirSync(out, { recursive: true })
fs.writeFileSync(path.join(out, MARK), 'Built by npm run site. This folder is cleared and rebuilt by the next build.\n')
for (const [p, text] of files) {
  const file = path.join(out, p)
  if (!file.startsWith(out + path.sep)) throw new Error(`refusing a path outside ${out}: ${p}`)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
}
console.log(`site: ${files.size} files for "${pub.value.name}" in ${out}`)
