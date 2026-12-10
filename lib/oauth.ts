import {
  BrowserOAuthClient,
  atprotoLoopbackClientMetadata,
  buildLoopbackClientId,
  type OAuthSession,
} from '@atproto/oauth-client-browser'

const SITE_ORIGIN = process.env.NEXT_PUBLIC_SITE_ORIGIN ?? ''
export const HANDLE_RESOLVER = process.env.NEXT_PUBLIC_HANDLE_RESOLVER || 'https://bsky.social'
const PLC_DIRECTORY = process.env.NEXT_PUBLIC_PLC_DIRECTORY || undefined
const ALLOW_HTTP = process.env.NEXT_PUBLIC_ALLOW_HTTP === '1'

// Signing in asks only for the `atproto` scope: who the person is. It can't read private data or write
// anything to their account with it. Publishing asks once more, when the person first clicks Publish, for
// write access to one collection, site.standard.document. The client metadata names both, the most Garden
// can ever ask for.
export const SIGN_IN_SCOPE = 'atproto'
export const PUBLISH_SCOPE = 'atproto repo:site.standard.document'
const SCOPE = PUBLISH_SCOPE

/** On a deployment, send a visitor on any other address of it to the one the client metadata names. */
export function wrongOrigin(): string | null {
  if (!SITE_ORIGIN || window.location.origin === SITE_ORIGIN) return null
  return SITE_ORIGIN + window.location.pathname + window.location.search
}

export function makeClient(onSessionDeleted?: (did: string) => void): BrowserOAuthClient {
  const common = {
    onSessionDeleted: onSessionDeleted && ((did: string) => onSessionDeleted(did)),
    handleResolver: HANDLE_RESOLVER,
    plcDirectoryUrl: PLC_DIRECTORY,
    allowHttp: ALLOW_HTTP,
  }
  if (SITE_ORIGIN) {
    return new BrowserOAuthClient({
      ...common,
      clientMetadata: {
        client_id: `${SITE_ORIGIN}/oauth/client-metadata.json`,
        client_name: 'Mysilio Garden',
        client_uri: SITE_ORIGIN,
        redirect_uris: [`${SITE_ORIGIN}/`],
        scope: SCOPE,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
        application_type: 'web',
        dpop_bound_access_tokens: true,
      },
    })
  }
  // A local build: the loopback client, which a PDS knows without fetching anything. Its metadata is
  // read from the client id itself, which carries the redirect address and the scope.
  const clientId = `${buildLoopbackClientId(window.location)}&scope=${encodeURIComponent(SCOPE)}`
  return new BrowserOAuthClient({ ...common, clientMetadata: atprotoLoopbackClientMetadata(clientId) })
}

// The handle a person typed, kept beside their DID so a returning visit can show it without asking
// any server. The PDS checked that the handle and the DID point at each other during sign-in.
const HANDLE_KEY = 'garden:handle:'
export function rememberHandle(did: string, handle: string) {
  try { localStorage.setItem(HANDLE_KEY + did, handle) } catch {}
}
export function knownHandle(did: string): string | null {
  try { return localStorage.getItem(HANDLE_KEY + did) } catch { return null }
}
export function forgetHandle(did: string) {
  try { localStorage.removeItem(HANDLE_KEY + did) } catch {}
}

export type { OAuthSession }
