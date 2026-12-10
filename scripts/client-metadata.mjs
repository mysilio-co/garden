// Writes public/oauth/client-metadata.json, the AT Protocol OAuth client metadata a PDS fetches
// from client_id. Runs before every build (npm's prebuild). A local build writes none, since a
// loopback client needs none.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { siteOrigin } from './site-origin.mjs'
import { PUBLISH_SCOPE } from '../lib/scopes.ts'

const origin = siteOrigin()
const file = new URL('../public/oauth/client-metadata.json', import.meta.url)
if (!origin) {
  rmSync(file, { force: true })
  console.log('client-metadata: no site origin, loopback client, no file written')
} else {
  const metadata = {
    client_id: `${origin}/oauth/client-metadata.json`,
    client_name: 'Mysilio Garden',
    client_uri: origin,
    redirect_uris: [`${origin}/`],
    scope: PUBLISH_SCOPE,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
    application_type: 'web',
    dpop_bound_access_tokens: true,
  }
  mkdirSync(new URL('.', file), { recursive: true })
  writeFileSync(file, JSON.stringify(metadata, null, 2) + '\n')
  console.log(`client-metadata: ${metadata.client_id}`)
}
