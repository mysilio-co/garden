// A publication's static site, as files: an index of its notes, one page per note, and the verification
// Standard.site asks for. Each note page carries <link rel="site.standard.document"> with the note's AT
// address, and /.well-known/site.standard.publication returns the publication's. Links between notes in
// the same publication become relative links, so the site works under any path. No script, no tracker,
// no font from elsewhere: plain HTML and one inline stylesheet, coloured by the publication's theme.
import { contentToHtml, escapeHtml } from './html'
import type { Content } from './leaflet'

export interface SiteDocument { uri: string; value: Record<string, unknown> }
export interface SiteInput {
  publication: { uri: string; value: Record<string, unknown> }
  documents: SiteDocument[]
}

type Rgb = { r?: unknown; g?: unknown; b?: unknown }
const rgb = (c: unknown, fallback: string) => {
  const x = (c ?? {}) as Rgb
  const ok = [x.r, x.g, x.b].every((v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 255)
  return ok ? `rgb(${x.r}, ${x.g}, ${x.b})` : fallback
}

/** The folder a note's page lives in: its `path` when that is a plain path, else its record key. */
export function pagePath(doc: SiteDocument): string {
  const p = typeof doc.value.path === 'string' ? doc.value.path : ''
  const clean = p.replace(/^\/+|\/+$/g, '')
  return /^[A-Za-z0-9._~-]+(\/[A-Za-z0-9._~-]+)*$/.test(clean) && !clean.split('/').includes('..') ? clean : doc.uri.split('/').pop()!
}

function style(theme: Record<string, unknown> | undefined): string {
  const t = theme ?? {}
  return `:root{--bg:${rgb(t.background, '#fffdf8')};--fg:${rgb(t.foreground, '#1f2937')};--accent:${rgb(t.accent, '#0c7a8a')};--accent-fg:${rgb(t.accentForeground, '#ffffff')}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:18px/1.6 Georgia,'Iowan Old Style',serif}
main,header,footer{max-width:42rem;margin:0 auto;padding:1.5rem 1rem}header a{color:inherit;text-decoration:none;font-weight:700}
a{color:var(--accent)}h1,h2,h3,h4{line-height:1.25}blockquote{margin:1rem 0;padding-left:1rem;border-left:3px solid var(--accent)}
pre{overflow-x:auto;padding:.75rem;background:rgba(127,127,127,.12)}code{font-family:ui-monospace,Menlo,monospace;font-size:.9em}
mark{background:var(--accent);color:var(--accent-fg)}.muted{opacity:.7;font-size:.9em}ul.notes{list-style:none;padding:0}ul.notes li{margin:0 0 1rem}`
}

function page(o: { title: string; siteName: string; home: string; head: string; body: string; theme?: Record<string, unknown> }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(o.title)}</title>
${o.head}
<style>${style(o.theme)}</style>
</head>
<body>
<header><a href="${o.home}">${escapeHtml(o.siteName)}</a></header>
<main>
${o.body}
</main>
</body>
</html>
`
}

const day = (iso: unknown) => (typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : '')

/** The site's files, path to text. Only notes whose `site` is this publication are included. */
export function buildSite(input: SiteInput): Map<string, string> {
  const pub = input.publication
  const name = String(pub.value.name ?? 'Untitled publication')
  const theme = pub.value.basicTheme as Record<string, unknown> | undefined
  const base = String(pub.value.url ?? '').replace(/\/+$/, '')
  const docs = input.documents
    .filter((d) => d.value.site === pub.uri)
    .sort((a, b) => String(b.value.publishedAt ?? '').localeCompare(String(a.value.publishedAt ?? '')))
  const where = new Map(docs.map((d) => [d.uri, pagePath(d)]))
  const files = new Map<string, string>()

  files.set('.well-known/site.standard.publication', pub.uri)

  for (const d of docs) {
    const path = where.get(d.uri)!
    const up = '../'.repeat(path.split('/').length)
    const title = String(d.value.title ?? 'Untitled')
    const content = d.value.content as Content | undefined
    const html = content?.$type === 'pub.leaflet.content' ? contentToHtml(content, (u) => (where.has(u) ? `${up}${where.get(u)}/` : null)) : ''
    const date = day(d.value.publishedAt)
    files.set(`${path}/index.html`, page({
      title: `${title} · ${name}`, siteName: name, home: up, theme,
      head: `<link rel="site.standard.document" href="${escapeHtml(d.uri)}">${base ? `\n<link rel="canonical" href="${escapeHtml(`${base}/${path}`)}">` : ''}`,
      body: `<article>\n<h1>${escapeHtml(title)}</h1>\n${date ? `<p class="muted"><time datetime="${date}">${date}</time></p>\n` : ''}${html}\n</article>`,
    }))
  }

  const list = docs.map((d) => {
    const date = day(d.value.publishedAt)
    return `<li><a href="./${where.get(d.uri)}/">${escapeHtml(String(d.value.title ?? 'Untitled'))}</a>${date ? ` <span class="muted">${date}</span>` : ''}</li>`
  }).join('\n')
  const description = typeof pub.value.description === 'string' ? `<p>${escapeHtml(pub.value.description)}</p>\n` : ''
  files.set('index.html', page({
    title: name, siteName: name, home: './', theme,
    head: `<link rel="site.standard.publication" href="${escapeHtml(pub.uri)}">`,
    body: `<h1>${escapeHtml(name)}</h1>\n${description}${docs.length ? `<ul class="notes">\n${list}\n</ul>` : '<p class="muted">Nothing published here yet.</p>'}`,
  }))
  return files
}
