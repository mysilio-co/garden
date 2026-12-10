// The OAuth scopes Garden asks for, in one place for the app and the build script that writes the
// client metadata. Signing in asks only for `atproto`: who the person is. The first Publish asks once
// more for write access to two collections: the publication the person names (site.standard.publication)
// and the notes published in it (site.standard.document). Nothing else, ever.
export const SIGN_IN_SCOPE = 'atproto'
export const PUBLISH_COLLECTIONS = ['site.standard.publication', 'site.standard.document']
export const PUBLISH_SCOPE = ['atproto', ...PUBLISH_COLLECTIONS.map((c) => `repo:${c}`)].join(' ')
