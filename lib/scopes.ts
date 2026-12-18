export const SPACE_TYPE = 'garden.mysilio.space.garden'
export const GARDEN_COLLECTIONS = ['site.standard.document', 'pub.leaflet.comment', 'at.margin.note', 'community.lexicon.bookmarks.bookmark', 'place.stream.chat.message', 'garden.mysilio.garden']
export const GARDEN_SCOPE = `space:${SPACE_TYPE}?${[...GARDEN_COLLECTIONS.map((c) => `collection=${c}`), 'manage=create', 'manage=update'].join('&')}`
export const IMAGE_UPLOAD_SCOPE = 'blob:image/*'
export const PUBLISH_COLLECTIONS = ['site.standard.publication', 'site.standard.document']
export const PUBLISH_SCOPES = PUBLISH_COLLECTIONS.map((c) => `repo:${c}`)
export const serviceDidForHost = (url: string) => `did:web:${new URL(url).host.replace(/:/g, '%3A')}`
export const HOSTED_KNOT = process.env.NEXT_PUBLIC_HOSTED_KNOT || 'https://knot1.tangled.sh'
export const HOSTED_KNOT_AUDIENCE = `${serviceDidForHost(HOSTED_KNOT)}#tangled_knot`
export const REPOSITORY_SCOPES = [
  'repo:org.tangled.repo.declaration?action=create',
  `rpc:org.tangled.repo.createRepo?aud=${HOSTED_KNOT_AUDIENCE}`,
  `rpc:org.tangled.git.receivePack?aud=${HOSTED_KNOT_AUDIENCE}`,
]
export const NOT_ALLOWED = 'Not allowed at sign-in'
export const IDENTITY_SCOPE = 'atproto'
/** Everything Garden uses, asked for once, at sign-in. */
export const SIGN_IN_SCOPE = [IDENTITY_SCOPE, GARDEN_SCOPE, IMAGE_UPLOAD_SCOPE, ...PUBLISH_SCOPES, ...REPOSITORY_SCOPES].join(' ')
export const SIGN_IN_SCOPE_NO_GARDEN = [IDENTITY_SCOPE, ...PUBLISH_SCOPES, ...REPOSITORY_SCOPES].join(' ')

export const grantsAll = (granted: string, wanted: string) => { const held = granted.split(' '); return wanted.split(' ').every((s) => held.includes(s)) }
export const grantsRepositories = (scope: string) => grantsAll(scope, REPOSITORY_SCOPES.join(' '))
export const grantsGarden = (scope: string) => scope.split(' ').some((s) => s.startsWith(`space:${SPACE_TYPE}`))

/** What this browser has found the person's server can't grant: private gardens, or anything past identity. */
export type ServerLimit = 'none' | 'no-garden' | 'identity-only'
const LIMIT = 'garden:server-without-spaces'
const STORED: Record<Exclude<ServerLimit, 'none'>, string> = { 'no-garden': '1', 'identity-only': 'identity' }
export function serverLimit(): ServerLimit {
  try { const v = localStorage.getItem(LIMIT); return v === STORED['identity-only'] ? 'identity-only' : v === STORED['no-garden'] ? 'no-garden' : 'none' } catch { return 'none' }
}
export const markServerLimit = (limit: Exclude<ServerLimit, 'none'>) => { try { localStorage.setItem(LIMIT, STORED[limit]) } catch {} }
export const serverWithoutSpaces = () => serverLimit() !== 'none'
export const markServerWithoutSpaces = () => { if (!serverWithoutSpaces()) markServerLimit('no-garden') }
export const clearServerWithoutSpaces = () => { try { localStorage.removeItem(LIMIT) } catch {} }

export const signInScope = (limit: ServerLimit) => (limit === 'none' ? SIGN_IN_SCOPE : limit === 'no-garden' ? SIGN_IN_SCOPE_NO_GARDEN : IDENTITY_SCOPE)
/** The next smaller sign-in after a server refuses a scope, or null when only identity was asked for. */
export const nextLimit = (limit: ServerLimit): Exclude<ServerLimit, 'none'> | null => (limit === 'none' ? 'no-garden' : limit === 'no-garden' ? 'identity-only' : null)
