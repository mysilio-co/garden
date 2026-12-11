export function siteOrigin(env = process.env) {
  if (env.SITE_ORIGIN) return env.SITE_ORIGIN.replace(/\/+$/, '')
  if (env.VERCEL_BRANCH_URL) return `https://${env.VERCEL_BRANCH_URL}`
  return ''
}
