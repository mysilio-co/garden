// Ian's rule (2026-12-10): the person names the publication in the first Publish. Before 62d1054 there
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
