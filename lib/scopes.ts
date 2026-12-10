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
