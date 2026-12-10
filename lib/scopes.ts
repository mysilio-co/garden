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
