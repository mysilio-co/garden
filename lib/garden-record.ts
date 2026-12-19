export const GARDEN_RECORD = 'garden.mysilio.garden'
const DECLARATION = 'org.tangled.repo.declaration'

/** What a garden's settings name: the domain its website is served at, the publication it shows and the repository it is built from. */
export type SiteSettings = { domain: string; publication: string | null; repository: { owner: string; name: string } | null }

export const NO_SETTINGS: SiteSettings = { domain: '', publication: null, repository: null }

const sameRepository = (a: SiteSettings['repository'], b: SiteSettings['repository']) => a?.owner === b?.owner && a?.name === b?.name

export const sameSettings = (a: SiteSettings, b: SiteSettings) => a.domain === b.domain && a.publication === b.publication && sameRepository(a.repository, b.repository)

/** The settings on screen with the stored value of every field the person hasn't changed since `loaded`. */
export function mergeSettings(shown: SiteSettings, loaded: SiteSettings, stored: SiteSettings): SiteSettings {
  return {
    domain: shown.domain === loaded.domain ? stored.domain : shown.domain,
    publication: shown.publication === loaded.publication ? stored.publication : shown.publication,
    repository: sameRepository(shown.repository, loaded.repository) ? stored.repository : shown.repository,
  }
}

/** The garden record keyed self in a garden's own space, with the settings in it. Fields of the record this does not set are kept. */
export function gardenRecord(settings: SiteSettings, name: string, existing: Record<string, unknown> | null, now = new Date()): Record<string, unknown> {
  const record: Record<string, unknown> = { ...(existing ?? {}), $type: GARDEN_RECORD, name: typeof existing?.name === 'string' ? existing.name : name, createdAt: typeof existing?.createdAt === 'string' ? existing.createdAt : now.toISOString() }
  delete record.domain; delete record.publication; delete record.repository
  if (settings.domain.length > 253) throw new Error('The domain is longer than 253 characters')
  if (settings.domain) record.domain = settings.domain
  if (settings.publication) record.publication = settings.publication
  if (settings.repository) record.repository = `at://${settings.repository.owner}/${DECLARATION}/${settings.repository.name}`
  return record
}

/** The settings a garden record holds; a field that is missing or malformed reads as unset. */
export function settingsOf(record: Record<string, unknown> | null): SiteSettings {
  const repo = typeof record?.repository === 'string' ? /^at:\/\/([^/]+)\/org\.tangled\.repo\.declaration\/([^/]+)$/.exec(record.repository) : null
  return {
    domain: typeof record?.domain === 'string' ? record.domain : '',
    publication: typeof record?.publication === 'string' && record.publication.startsWith('at://') ? record.publication : null,
    repository: repo ? { owner: repo[1], name: repo[2] } : null,
  }
}

