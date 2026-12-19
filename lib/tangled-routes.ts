export type RepositoryTab =
  | { tab: 'files'; ref: string | null; path: string }
  | { tab: 'file'; ref: string; path: string }
  | { tab: 'issues' }
  | { tab: 'issue'; number: string }

export type RepositoryRoute = { owner: string; name: string } & RepositoryTab

const DID = /^did:(plc|web):[A-Za-z0-9._:%-]{1,2048}$/
const NAME = /^[A-Za-z0-9._~:-]{1,512}$/

const decode = (s: string): string | null => { try { return decodeURIComponent(s) } catch { return null } }
const encodePath = (path: string) => path.split('/').filter(Boolean).map(encodeURIComponent).join('/')
const decodePath = (parts: string[]): string | null => {
  const decoded = parts.map(decode)
  return decoded.some((p) => p === null || p === '' || p === '.' || p === '..') ? null : decoded.join('/')
}

export function parseRepositoryHash(hash: string): RepositoryRoute | 'list' | null {
  if (hash === '#/repositories') return 'list'
  if (!hash.startsWith('#/repositories/')) return null
  const parts = hash.slice('#/repositories/'.length).split('/')
  const [ownerPart, namePart, tab, ...rest] = parts
  const owner = ownerPart === undefined ? null : decode(ownerPart)
  const name = namePart === undefined ? null : decode(namePart)
  if (!owner || !name || !DID.test(owner) || !NAME.test(name)) return null
  if (tab === undefined) return { owner, name, tab: 'files', ref: null, path: '' }
  if (tab === 'issues') {
    if (rest.length === 0) return { owner, name, tab: 'issues' }
    const number = rest.length === 1 ? decode(rest[0]) : null
    return number && NAME.test(number) ? { owner, name, tab: 'issue', number } : null
  }
  if (tab === 'tree' || tab === 'blob') {
    const [refPart, ...pathParts] = rest
    const ref = refPart === undefined ? null : decode(refPart)
    if (!ref) return null
    const path = pathParts.length ? decodePath(pathParts) : ''
    if (path === null) return null
    if (tab === 'blob') return path ? { owner, name, tab: 'file', ref, path } : null
    return { owner, name, tab: 'files', ref, path }
  }
  return null
}

export function repositoryHash(route: RepositoryRoute | 'list'): string {
  if (route === 'list') return '#/repositories'
  const base = `#/repositories/${encodeURIComponent(route.owner)}/${encodeURIComponent(route.name)}`
  switch (route.tab) {
    case 'issues': return `${base}/issues`
    case 'issue': return `${base}/issues/${encodeURIComponent(route.number)}`
    case 'file': return `${base}/blob/${encodeURIComponent(route.ref)}/${encodePath(route.path)}`
    case 'files':
      if (route.ref === null) return base
      return route.path ? `${base}/tree/${encodeURIComponent(route.ref)}/${encodePath(route.path)}` : `${base}/tree/${encodeURIComponent(route.ref)}`
  }
}
