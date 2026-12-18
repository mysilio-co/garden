export const SPACE_TYPE = 'garden.mysilio.space.garden'
export const GARDEN_COLLECTIONS = ['site.standard.document', 'pub.leaflet.comment', 'at.margin.note', 'community.lexicon.bookmarks.bookmark', 'place.stream.chat.message', 'garden.mysilio.garden']
export const GARDEN_SCOPE = `space:${SPACE_TYPE}?${[...GARDEN_COLLECTIONS.map((c) => `collection=${c}`), 'manage=create', 'manage=update'].join('&')}`
export const IMAGE_UPLOAD_SCOPE = 'blob:image/*'
export const SIGN_IN_SCOPE = ['atproto', GARDEN_SCOPE, IMAGE_UPLOAD_SCOPE].join(' ')
export const PUBLISH_COLLECTIONS = ['site.standard.publication', 'site.standard.document']
export const PUBLISH_SCOPE = [SIGN_IN_SCOPE, ...PUBLISH_COLLECTIONS.map((c) => `repo:${c}`)].join(' ')

export const PUBLISH_SCOPE_NO_GARDEN = ['atproto', ...PUBLISH_COLLECTIONS.map((c) => `repo:${c}`)].join(' ')
export const serviceDidForHost = (url: string) => `did:web:${new URL(url).host.replace(/:/g, '%3A')}`
export const HOSTED_KNOT = process.env.NEXT_PUBLIC_HOSTED_KNOT || 'https://knot1.tangled.sh'
export const HOSTED_KNOT_AUDIENCE = `${serviceDidForHost(HOSTED_KNOT)}#tangled_knot`
export const REPOSITORY_SCOPES = [
  'repo:org.tangled.repo.declaration?action=create',
  `rpc:org.tangled.repo.createRepo?aud=${HOSTED_KNOT_AUDIENCE}`,
  `rpc:org.tangled.git.receivePack?aud=${HOSTED_KNOT_AUDIENCE}`,
]
export const FULL_SCOPE = [PUBLISH_SCOPE, ...REPOSITORY_SCOPES].join(' ')
export const FULL_SCOPE_NO_GARDEN = [PUBLISH_SCOPE_NO_GARDEN, ...REPOSITORY_SCOPES].join(' ')
/** What a later ask asks for: the scope the feature needs, plus whatever the session already holds that the client still declares. */
export function scopeToAsk(kind: 'publish' | 'repositories', granted: string, withoutSpaces: boolean): string {
  const wanted = kind === 'publish' ? (withoutSpaces ? PUBLISH_SCOPE_NO_GARDEN : PUBLISH_SCOPE) : (withoutSpaces ? FULL_SCOPE_NO_GARDEN : FULL_SCOPE)
  return keepGranted(wanted, granted, withoutSpaces)
}

/** The scope wanted, with each declared part of the granted scope added back, so a second consent never narrows the first. */
export function keepGranted(wanted: string, granted: string, withoutSpaces: boolean): string {
  const declared = new Set(FULL_SCOPE.split(' '))
  const out = wanted.split(' ').filter(Boolean)
  for (const s of granted.split(' ')) if (s && declared.has(s) && !out.includes(s) && !(withoutSpaces && s.startsWith('space:'))) out.push(s)
  return out.join(' ')
}

export const grantsRepositories = (scope: string) => { const granted = scope.split(' '); return REPOSITORY_SCOPES.every((s) => granted.includes(s)) }
const NO_GARDEN = 'garden:server-without-spaces'
export const serverWithoutSpaces = () => { try { return localStorage.getItem(NO_GARDEN) === '1' } catch { return false } }
export const markServerWithoutSpaces = () => { try { localStorage.setItem(NO_GARDEN, '1') } catch {} }

const ASKED = 'garden:asked-for-garden'
export const markAskedForGarden = () => { try { sessionStorage.setItem(ASKED, '1') } catch {} }
export function takeAskedForGarden(): boolean {
  try { const v = sessionStorage.getItem(ASKED) === '1'; sessionStorage.removeItem(ASKED); return v } catch { return false }
}
export const grantsGarden = (scope: string) => scope.split(' ').some((s) => s.startsWith(`space:${SPACE_TYPE}`))
export const clearServerWithoutSpaces = () => { try { localStorage.removeItem(NO_GARDEN) } catch {} }

/** What sign-in asks for: the garden too, unless this browser has found the server has none. */
export const signInScope = (withoutSpaces: boolean) => (withoutSpaces ? 'atproto' : SIGN_IN_SCOPE)

/** After the server answers a sign-in: whether it has shown it offers no private gardens, and what to tell
 * the person. `error` is the OAuth error code on the way back, if any; `grantedScope` the scope granted. */
export function afterSignIn(o: { askedForGarden: boolean; grantedScope?: string; error?: string | null; errorMessage?: string }): { withoutSpaces: boolean; message?: string } {
  if (o.error === 'invalid_scope' && o.askedForGarden)
    return { withoutSpaces: true, message: "Your server has no private gardens; sign in again." }
  if (o.error === 'access_denied') return { withoutSpaces: false, message: 'Sign-in cancelled.' }
  if (o.error) return { withoutSpaces: false, message: `Sign-in didn't finish: ${o.errorMessage ?? o.error}` }
  if (o.askedForGarden && o.grantedScope !== undefined && !grantsGarden(o.grantedScope)) return { withoutSpaces: true }
  return { withoutSpaces: false }
}

/** A sign-in refused before the redirect: the scope to try again with (identity alone) if the garden scope was
 * the trouble, or null to report the error. */
export const retryScopeAfterStartError = (message: string, withoutSpaces: boolean): string | null =>
  !withoutSpaces && /scope/i.test(message) ? 'atproto' : null
