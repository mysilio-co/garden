import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

const READ = `
  const { default: config } = await import('./next.config.ts')
  Object.assign(process.env, config.env)
  const w = await import('./lib/tangled-write.ts'), s = await import('./lib/scopes.ts')
  console.log(JSON.stringify({ knot: w.HOSTED_KNOT, spindle: w.HOSTED_SPINDLE, api: w.TANGLED_API, starter: w.SITE_STARTER, audience: s.HOSTED_KNOT_AUDIENCE, scopes: s.REPOSITORY_SCOPES }))`
const SETTINGS = ['HOSTED_KNOT', 'HOSTED_SPINDLE', 'TANGLED_API', 'SITE_STARTER']

function built(settings: Record<string, string>) {
  const env = { ...process.env, ...settings }
  for (const name of SETTINGS) { if (!(name in settings)) delete env[name]; delete env[`NEXT_PUBLIC_${name}`] }
  return JSON.parse(execFileSync(process.execPath, ['--no-warnings', '--import', './tests/register.mjs', '--input-type=module', '-e', READ], { env, encoding: 'utf8' }))
}

const scopesFor = (audience: string) => [
  'repo:org.tangled.repo.declaration?action=create',
  `rpc:org.tangled.repo.createRepo?aud=${audience}`,
  `rpc:org.tangled.git.receivePack?aud=${audience}`,
]

test("a build with no Tangled settings uses Tangled's own servers", () => {
  const audience = 'did:web:knot1.tangled.sh#tangled_knot'
  assert.deepEqual(built({}), {
    knot: 'https://knot1.tangled.sh', spindle: 'https://spindle.tangled.network', api: 'https://api.tangled.org',
    starter: 'did:plc:z5d5oihihim55ejgwloosjvh', audience, scopes: scopesFor(audience),
  })
})

test('a build with Tangled settings uses those servers, and sign-in asks for that knot', () => {
  const audience = 'did:web:knot.garden.test#tangled_knot'
  const settings = { HOSTED_KNOT: 'https://knot.garden.test', HOSTED_SPINDLE: 'https://spindle.garden.test', TANGLED_API: 'https://api.garden.test', SITE_STARTER: 'did:plc:startstartstartstartstar' }
  assert.deepEqual(built(settings), {
    knot: settings.HOSTED_KNOT, spindle: settings.HOSTED_SPINDLE, api: settings.TANGLED_API, starter: settings.SITE_STARTER,
    audience, scopes: scopesFor(audience),
  })
})
