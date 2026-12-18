/** Proposes the files in /tmp/change to the website alice.test made last, as agents.test. The one argument is the title. */
import { fromEnvironment, propose } from '../propose.mjs'

const env = fromEnvironment()
const q = new URLSearchParams({ repo: process.env.PERSON_HANDLE, collection: 'org.tangled.repo.declaration', limit: '100' })
const { records = [] } = await (await fetch(`${process.env.PDS}/xrpc/com.atproto.repo.listRecords?${q}`)).json()
const newest = records.sort((a, b) => String(a.value.createdAt).localeCompare(String(b.value.createdAt))).at(-1)
try {
  if (!newest) throw new Error('alice.test has no website yet. In Garden, open a garden\'s Settings and press New repository.')
  const copy = newest.uri.split('/').pop()
  await propose({ env, passwordFile: process.env.AGENT_PASSWORD_FILE, site: newest.value.repo, copy, files: '/tmp/change', title: process.argv[2], send: true })
  console.log('Proposed. Garden shows it under Website within 15 seconds.')
} catch (e) {
  console.error(`Not proposed: ${String(e.stderr || e.message).trim()}`)
  process.exitCode = 1
}
