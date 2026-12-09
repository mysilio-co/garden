// Fails the build if any package in package-lock.json carries a licence outside the allowed list.
// Allowed: MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, 0BSD, MPL-2.0, OFL-1.1.
// A licence is an SPDX expression: "A OR B" passes if either side passes, "A AND B" only if both do.
// A package with no licence field, or a "WITH" exception, fails.
// scripts/licence-exceptions.json may list packages that pass anyway, each with its reason:
//   { "node_modules/caniuse-lite": "why this one is allowed" }
// Usage: node scripts/licence-check.mjs [path/to/package-lock.json] [path/to/licence-exceptions.json]
import { readFileSync, existsSync } from 'node:fs'

const ALLOWED = new Set(['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', '0BSD', 'MPL-2.0', 'OFL-1.1'])
const lockPath = process.argv[2] ?? 'package-lock.json'
const exceptionsPath = process.argv[3] ?? 'scripts/licence-exceptions.json'

function tokens(expr) {
  return expr.replace(/\(/g, ' ( ').replace(/\)/g, ' ) ').trim().split(/\s+/).filter(Boolean)
}

function evaluate(expr) {
  const t = tokens(expr)
  let i = 0
  const primary = () => {
    const tok = t[i++]
    if (tok === undefined) throw new Error('unexpected end')
    if (tok === '(') {
      const v = or()
      if (t[i++] !== ')') throw new Error('missing )')
      return v
    }
    if (tok === ')' || tok === 'AND' || tok === 'OR' || tok === 'WITH') throw new Error(`unexpected ${tok}`)
    if (t[i] === 'WITH') { i += 2; return false }
    return ALLOWED.has(tok)
  }
  const and = () => { let v = primary(); while (t[i] === 'AND') { i++; const r = primary(); v = v && r } return v }
  const or = () => { let v = and(); while (t[i] === 'OR') { i++; const r = and(); v = v || r } return v }
  const v = or()
  if (i !== t.length) throw new Error(`unexpected ${t[i]}`)
  return v
}

function licenceOf(entry) {
  const l = entry.license ?? entry.licenses
  if (typeof l === 'string') return l
  if (Array.isArray(l)) return l.map((x) => (typeof x === 'string' ? x : x?.type)).filter(Boolean).join(' OR ') || null
  if (l && typeof l === 'object' && typeof l.type === 'string') return l.type
  return null
}

const lock = JSON.parse(readFileSync(lockPath, 'utf8'))
if (!lock.packages || typeof lock.packages !== 'object') {
  console.error(`licence-check: ${lockPath} has no "packages" (lockfile version 2 or 3 is needed)`)
  process.exit(2)
}
const exceptions = existsSync(exceptionsPath) ? JSON.parse(readFileSync(exceptionsPath, 'utf8')) : {}
for (const [name, reason] of Object.entries(exceptions)) {
  if (typeof reason !== 'string' || !reason.trim()) {
    console.error(`licence-check: the exception for ${name} gives no reason`)
    process.exit(2)
  }
}

const failures = []
let checked = 0
let excepted = 0
for (const [path, entry] of Object.entries(lock.packages)) {
  if (path === '' || entry.link) continue
  checked++
  const licence = licenceOf(entry)
  let ok = false
  let why = ''
  if (!licence) why = 'no licence field'
  else {
    try { ok = evaluate(licence) } catch (e) { why = `unreadable licence (${e.message})` }
    if (!ok && !why) why = 'not on the allowed list'
  }
  if (ok) continue
  if (Object.hasOwn(exceptions, path)) { excepted++; continue }
  failures.push({ path, licence: licence ?? '(none)', why, optional: Boolean(entry.optional), dev: Boolean(entry.dev) })
}

for (const f of failures) {
  console.error(`licence-check: ${f.path}: ${f.licence}: ${f.why}${f.optional ? ' (optional)' : ''}${f.dev ? ' (dev)' : ''}`)
}
console.log(`licence-check: ${checked} packages, ${failures.length} failing, ${excepted} allowed by exception`)
process.exit(failures.length ? 1 : 0)
