/** Puts the built Garden where the proxy serves it, naming this start's starter repository, and stays up for the tests. */
import fs from 'node:fs'
import path from 'node:path'

const PLACEHOLDER = 'did:plc:starterstarterstarterstar'
while (!fs.existsSync('/shared/starter')) await new Promise((r) => setTimeout(r, 200))
const starter = fs.readFileSync('/shared/starter', 'utf8')
let named = 0
fs.cpSync('/garden/out', '/site', { recursive: true })
for (const e of fs.readdirSync('/site', { recursive: true, withFileTypes: true })) {
  if (!e.isFile() || !/\.(js|html|txt)$/.test(e.name)) continue
  const file = path.join(e.parentPath, e.name)
  const text = fs.readFileSync(file, 'utf8')
  if (text.includes(PLACEHOLDER)) { fs.writeFileSync(file, text.replaceAll(PLACEHOLDER, starter)); named++ }
}
if (!named) throw new Error('the built Garden does not name a starter repository')
fs.writeFileSync('/site/ready', 'ready\n')
console.log(`Garden is served, starter ${starter}`)
setInterval(() => {}, 1 << 30)
process.on('SIGTERM', () => process.exit(0))
