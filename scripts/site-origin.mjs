// The one public origin a deployment signs in from. On a Vercel preview it is the branch's stable
// address (VERCEL_BRANCH_URL), so a redirect from the PDS always comes back to the origin that
// started the sign-in. SITE_ORIGIN overrides it. Empty means a local build: the loopback client.
export function siteOrigin(env = process.env) {
  if (env.SITE_ORIGIN) return env.SITE_ORIGIN.replace(/\/+$/, '')
  if (env.VERCEL_BRANCH_URL) return `https://${env.VERCEL_BRANCH_URL}`
  return ''
}
