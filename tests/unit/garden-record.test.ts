import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NO_SETTINGS, gardenRecord, mergeSettings, sameSettings, settingsOf } from '@/lib/garden-record'

const NOW = new Date('2026-12-18T01:00:00Z')
const PUB = 'at://did:plc:owner/site.standard.publication/3pub'

test('the garden record holds the domain, the publication and the repository as a declaration address', () => {
  const r = gardenRecord({ domain: 'example.test', publication: PUB, repository: { owner: 'did:plc:owner', name: 'example.test' } }, 'Personal', null, NOW)
  assert.deepEqual(r, {
    $type: 'garden.mysilio.garden', name: 'Personal', createdAt: '2026-12-18T01:00:00.000Z',
    domain: 'example.test', publication: PUB, repository: 'at://did:plc:owner/org.tangled.repo.declaration/example.test',
  })
})

test('saving again keeps the name, the creation time and other fields, and drops a setting that was cleared', () => {
  const existing = { $type: 'garden.mysilio.garden', name: 'Kept', createdAt: '2026-01-01T00:00:00.000Z', description: 'd', domain: 'old.test', publication: PUB }
  const r = gardenRecord({ domain: 'new.test', publication: null, repository: null }, 'Personal', existing, NOW)
  assert.deepEqual(r, { $type: 'garden.mysilio.garden', name: 'Kept', createdAt: '2026-01-01T00:00:00.000Z', description: 'd', domain: 'new.test' })
})

test('the settings read back from a record are those written, and a malformed field reads as unset', () => {
  const settings = { domain: 'example.test', publication: PUB, repository: { owner: 'did:plc:owner', name: 'example.test' } }
  assert.deepEqual(settingsOf(gardenRecord(settings, 'Personal', null, NOW)), settings)
  assert.deepEqual(settingsOf({ domain: 3, publication: 'https://x', repository: 'at://did:plc:o/other.type/x' }), { domain: '', publication: null, repository: null })
  assert.deepEqual(settingsOf(null), { domain: '', publication: null, repository: null })
})

test('a domain longer than a domain can be is refused, not written', () => {
  assert.throws(() => gardenRecord({ domain: 'a'.repeat(254), publication: null, repository: null }, 'Personal', null, NOW), /253/)
})

test('settings are the same only when every field is', () => {
  const a = { domain: 'a.test', publication: PUB, repository: { owner: 'did:plc:o', name: 'a' } }
  assert.ok(sameSettings(a, { ...a, repository: { ...a.repository } }))
  assert.ok(sameSettings(NO_SETTINGS, settingsOf(null)))
  for (const other of [{ domain: 'b.test' }, { publication: null }, { repository: null }, { repository: { owner: 'did:plc:o', name: 'b' } }, { repository: { owner: 'did:plc:p', name: 'a' } }]) assert.ok(!sameSettings(a, { ...a, ...other }), JSON.stringify(other))
})

test('a field the person changed stays, and every other field takes the stored value', () => {
  const loaded = { domain: 'a.test', publication: PUB, repository: { owner: 'did:plc:o', name: 'a' } }
  const stored = { domain: 'stored.test', publication: null, repository: { owner: 'did:plc:o', name: 'stored' } }
  assert.deepEqual(mergeSettings(loaded, loaded, stored), stored)
  assert.deepEqual(mergeSettings({ ...loaded, domain: 'mine.test' }, loaded, stored), { ...stored, domain: 'mine.test' })
  assert.deepEqual(mergeSettings({ ...loaded, repository: null }, loaded, stored), { ...stored, repository: null })
  assert.deepEqual(mergeSettings({ ...NO_SETTINGS, domain: 'mine.test' }, NO_SETTINGS, loaded), { ...loaded, domain: 'mine.test' })
})
