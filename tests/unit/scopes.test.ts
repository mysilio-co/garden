import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { SIGN_IN_SCOPE, SIGN_IN_SCOPE_NO_GARDEN, grantsGarden } from '@/lib/scopes'

const GARDEN = 'space:garden.mysilio.space.garden?collection=site.standard.document&collection=pub.leaflet.comment&collection=at.margin.note&collection=community.lexicon.bookmarks.bookmark&collection=place.stream.chat.message&collection=garden.mysilio.garden&manage=create&manage=update'
const PUBLIC = [
  'atproto', 'repo:site.standard.publication', 'repo:site.standard.document', 'repo:org.tangled.repo.declaration?action=create',
  'rpc:org.tangled.repo.createRepo?aud=did:web:knot1.tangled.sh#tangled_knot', 'rpc:org.tangled.git.receivePack?aud=did:web:knot1.tangled.sh#tangled_knot',
]

test('signing in asks for everything Garden uses, and nothing more', () => {
  assert.deepEqual(SIGN_IN_SCOPE.split(' ').sort(), [...PUBLIC, 'blob:image/*', GARDEN].sort())
})

test('a server without private gardens is still asked for publishing and repositories', () => {
  assert.deepEqual(SIGN_IN_SCOPE_NO_GARDEN.split(' ').sort(), [...PUBLIC].sort())
})

test('a grant is read as including the garden only when it names the garden space', () => {
  assert.equal(grantsGarden(SIGN_IN_SCOPE), true)
  assert.equal(grantsGarden(SIGN_IN_SCOPE_NO_GARDEN), false)
})

test('no screen sends the person to their server for a permission: only the sign-in steps do', () => {
  const root = path.join(import.meta.dirname, '../..')
  const sources = ['app', 'lib'].flatMap((dir) => (readdirSync(path.join(root, dir), { recursive: true }) as string[])
    .filter((f) => /\.tsx?$/.test(f)).map((f) => path.join(dir, f)))
  const using = (pattern: RegExp) => sources.filter((f) => pattern.test(readFileSync(path.join(root, f), 'utf8'))).sort()
  assert.deepEqual(using(/\.(signIn|signInRedirect|signInPopup|authorize)\(/), ['lib/sign-in.ts'])
  assert.deepEqual(using(/Continue to your server/i), [])
})
