// A publication's site, served (the site build mode: SITE_PUBLICATION set at build). Each request renders the
// page from the publication's records on its owner's PDS, read through Next's data cache: answers are kept for
// SITE_REVALIDATE seconds (60 by default) and served stale while fresh ones are fetched. Built only in site mode
// (next.config.ts), so Garden's own build never includes it.
import { buildSite } from '@/lib/site'
import { fileFor, loadSite } from '@/lib/site-data'

const revalidate = Number(process.env.SITE_REVALIDATE ?? 60) || 60

export async function GET(_req: Request, ctx: { params: Promise<{ slug?: string[] }> }) {
  const { slug } = await ctx.params
  const publication = process.env.SITE_PUBLICATION ?? ''
  const files = buildSite(await loadSite({ publication, plcDirectory: process.env.PLC_DIRECTORY || undefined, revalidate }))
  const name = fileFor((slug ?? []).join('/'))
  const body = files.get(name)
  const headers: Record<string, string> = {
    'cache-control': `public, s-maxage=${revalidate}, stale-while-revalidate=${revalidate * 10}`,
    'x-site-build': process.env.SITE_BUILD_ID ?? '',
  }
  if (body === undefined) return new Response('Not found\n', { status: 404, headers: { ...headers, 'content-type': 'text/plain; charset=utf-8' } })
  return new Response(body, { headers: { ...headers, 'content-type': name.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8' } })
}
