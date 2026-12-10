// Bug: the markdown export wrote an `at-uri` for every note, though an unpublished note's AT address
// answers 400. Only a published note may carry one; the others carry Garden's own key.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { noteToMarkdown } from '@/lib/markdown'
import { noteLinking, uri } from './fixtures'

const titles: Record<string, string> = { '3aaaaaaaaaaab': 'Horsetail' }
const titleOf = (u: string) => titles[u.split('/').pop() ?? ''] ?? null

test('an unpublished note exports with garden-key and no at-uri', () => {
  const md = noteToMarkdown(noteLinking('3aaaaaaaaaaaa', 'Fern', '3aaaaaaaaaaab', 'Horsetail'), titleOf)
  assert.match(md, /^garden-key: "3aaaaaaaaaaaa"$/m)
  assert.doesNotMatch(md, /at-uri|at:\/\//)
})

test('a published note exports with its at-uri', () => {
  const md = noteToMarkdown(noteLinking('3aaaaaaaaaaaa', 'Fern', '3aaaaaaaaaaab', 'Horsetail', { publishedAt: '2026-12-10T00:00:00.000Z' }), titleOf)
  assert.match(md, new RegExp(`^at-uri: "${uri('3aaaaaaaaaaaa')}"$`, 'm'))
  assert.match(md, /\[\[Horsetail\]\]/)
})
