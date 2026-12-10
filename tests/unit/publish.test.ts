// Bug: publishing a note sent its links to notes that weren't published with their AT addresses,
// so the public record named private notes. By default those links go out as plain text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { recordFor } from '@/lib/publish'
import { noteLinking, uri } from './fixtures'

const note = noteLinking('3aaaaaaaaaaaa', 'Lichen', '3aaaaaaaaaaab', 'Symbiosis in lichens')

test('a link to an unpublished note goes out as plain text: the words, no address', () => {
  const rec = recordFor(note, 'https://alice.test', '2026-12-10T00:00:00.000Z', new Set([uri('3aaaaaaaaaaab')]))
  const json = JSON.stringify(rec)
  assert.doesNotMatch(json, /atMention|3aaaaaaaaaaab/)
  assert.match(json, /See Symbiosis in lichens for more\./)
})

test('a link kept on purpose keeps its address', () => {
  const rec = recordFor(note, 'https://alice.test', '2026-12-10T00:00:00.000Z', new Set())
  assert.match(JSON.stringify(rec), new RegExp(uri('3aaaaaaaaaaab')))
})

