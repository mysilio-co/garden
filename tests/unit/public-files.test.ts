import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const root = process.cwd()
const generated = new Set(['oauth'])

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (dir === join(root, 'public') && generated.has(name)) continue
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) sources(p, out)
    else if (/\.(tsx?|css)$/.test(name)) out.push(readFileSync(p, 'utf8'))
  }
  return out
}

test('every file in public/ is used by the app', () => {
  const code = [...sources(join(root, 'app')), ...sources(join(root, 'lib')), readFileSync(join(root, 'tailwind.config.js'), 'utf8')].join('\n')
  const unused = walk(join(root, 'public')).map((f) => '/' + relative(join(root, 'public'), f).split('\\').join('/')).filter((url) => !code.includes(url))
  assert.deepEqual(unused, [], `served but used nowhere in app/, lib/ or tailwind.config.js: ${unused.join(', ')}`)
})
