// The OAuth scopes Garden asks for, in one place for the app and the build script that writes the
// client metadata. Signing in asks for who the person is and for their private garden: spaces of type
// garden.mysilio.space.garden that they own, holding only the garden's collections. The first Publish asks
// once more for write access to two public collections: the publication the person names
// (site.standard.publication) and the notes published in it (site.standard.document). Nothing else, ever.
export const SPACE_TYPE = 'garden.mysilio.space.garden'
// The collections the space type allows (approved 2026-12-10). Naming them in the scope lets the server grant
// it without resolving the type's lexicon.
export const GARDEN_COLLECTIONS = ['site.standard.document', 'pub.leaflet.comment', 'at.margin.note', 'community.lexicon.bookmarks.bookmark']
export const GARDEN_SCOPE = `space:${SPACE_TYPE}?${[...GARDEN_COLLECTIONS.map((c) => `collection=${c}`), 'manage=create', 'manage=update'].join('&')}`
export const SIGN_IN_SCOPE = ['atproto', GARDEN_SCOPE].join(' ')
export const PUBLISH_COLLECTIONS = ['site.standard.publication', 'site.standard.document']
export const PUBLISH_SCOPE = [SIGN_IN_SCOPE, ...PUBLISH_COLLECTIONS.map((c) => `repo:${c}`)].join(' ')

// For a server that refuses the garden scope (one that doesn't offer spaces yet): Garden signs in for identity
// alone, keeps notes in the browser, and asks Publish's scope without the garden.
export const PUBLISH_SCOPE_NO_GARDEN = ['atproto', ...PUBLISH_COLLECTIONS.map((c) => `repo:${c}`)].join(' ')
const NO_GARDEN = 'garden:server-without-spaces'
export const serverWithoutSpaces = () => { try { return localStorage.getItem(NO_GARDEN) === '1' } catch { return false } }
export const markServerWithoutSpaces = () => { try { localStorage.setItem(NO_GARDEN, '1') } catch {} }

// Set just before a sign-in that asks for the garden; read once on the way back. If the grant then lacks the
// garden scope, the server dropped it: it doesn't offer spaces.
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
    return { withoutSpaces: true, message: "Your server doesn't offer private gardens yet. Sign in again, and Garden will keep your notes in this browser." }
  if (o.error === 'access_denied') return { withoutSpaces: false, message: 'Sign-in was cancelled. Nothing was saved.' }
  if (o.error) return { withoutSpaces: false, message: `Sign-in didn't finish: ${o.errorMessage ?? o.error}` }
  if (o.askedForGarden && o.grantedScope !== undefined && !grantsGarden(o.grantedScope)) return { withoutSpaces: true }
  return { withoutSpaces: false }
}

/** A sign-in refused before the redirect: the scope to try again with (identity alone) if the garden scope was
 * the trouble, or null to report the error. */
export const retryScopeAfterStartError = (message: string, withoutSpaces: boolean): string | null =>
  !withoutSpaces && /scope/i.test(message) ? 'atproto' : null
