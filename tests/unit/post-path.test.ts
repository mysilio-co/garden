// A post's address: made from its title the first time it's published, kept after that, and never the same
// as another post's address in the same publication.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { postPath } from '@/lib/publish'
import { noteLinking } from './fixtures'

const note = (rkey: string, title: string, extra = {}) => noteLinking(rkey, title, '3zzzzzzzzzzzz', 'x', extra)

test('two posts with the same title in one publication get -2 and -3', () => {
  const taken = new Set<string>()
  const a = postPath(note('3aaaaaaaaaaaa', 'Moss on the Oak'), taken); taken.add(a)
  const b = postPath(note('3bbbbbbbbbbbb', 'Moss on the oak!'), taken); taken.add(b)
  const c = postPath(note('3cccccccccccc', 'moss  on the oak'), taken)
  assert.deepEqual([a, b, c], ['/moss-on-the-oak', '/moss-on-the-oak-2', '/moss-on-the-oak-3'])
})

test('a post keeps the address it was first published at, even when another post now holds its slug', () => {
  const taken = new Set(['/moss'])
  assert.equal(postPath(note('3aaaaaaaaaaaa', 'Moss', { publishedPath: '/moss', publishedAt: '2026-12-10T00:00:00.000Z' }), taken), '/moss')
})

test('a post published before addresses came from titles keeps /<rkey>', () => {
  assert.equal(postPath(note('3aaaaaaaaaaaa', 'Moss', { publishedAt: '2026-12-09T00:00:00.000Z' }), new Set()), '/3aaaaaaaaaaaa')
})

test('a title with no letters or digits falls back to the record key', () => {
  assert.equal(postPath(note('3aaaaaaaaaaaa', '!!!'), new Set()), '/3aaaaaaaaaaaa')
})
