// The publishing rule (2026-12-10): the person names the publication in the first Publish. Before aee743b there
// was no such form.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkPublication, publicationRecord } from '@/lib/publish'

test('a new publication needs a name and an https web address', () => {
  assert.match(checkPublication({ name: ' ', url: 'https://example.test' }) ?? '', /name/)
  assert.match(checkPublication({ name: 'Mysilience', url: 'example.test' }) ?? '', /web address/)
  assert.equal(checkPublication({ name: 'Mysilience', url: 'https://example.test/blog/' }), null)
  assert.deepEqual(publicationRecord({ name: ' Mysilience ', url: 'https://example.test/blog/' }),
    { $type: 'site.standard.publication', name: 'Mysilience', url: 'https://example.test/blog' })
})

// The left nav's Publications section (2026-12-10) edits a publication's name, address and description.
// Garden must keep every other field the record has, such as a theme or another app's additions.
import { editedPublicationRecord } from '@/lib/publish'

test('editing a publication keeps the fields Garden does not edit', () => {
  const before = { $type: 'site.standard.publication', name: 'Old', url: 'https://old.test', description: 'Was', basicTheme: { $type: 'site.standard.theme.basic' }, preferences: { showInDiscover: false } }
  assert.deepEqual(editedPublicationRecord(before, { name: 'Mysilience', url: 'https://example.test/blog', description: '' }),
    { $type: 'site.standard.publication', name: 'Mysilience', url: 'https://example.test/blog', basicTheme: { $type: 'site.standard.theme.basic' }, preferences: { showInDiscover: false } })
})
