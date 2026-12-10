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
mark{background:var(--accent);color:var(--accent-fg)}.muted{opacity:.7;font-size:.9em}.tags{font-size:.9em}ul.notes{list-style:none;padding:0}ul.notes li{margin:0 0 1rem}`
}

// `home` is the relative way back to the index, or null on the index itself, whose h1 is already the name.
function page(o: { title: string; siteName: string; home: string | null; head: string; body: string; theme?: Record<string, unknown> }) {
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
${o.home === null ? '' : `<header><a href="${o.home}">${escapeHtml(o.siteName)}</a></header>\n`}<main>
${o.body}
</main>
</body>
</html>
`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const iso = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : '')
/** A date as a reader reads it, the same on every machine: "Dec 1, 2026" (UTC, English month names). */
export function readableDate(v: unknown): string {
  const s = iso(v)
  if (!s) return ''
  const d = new Date(s)
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`
}
const time = (v: unknown) => (iso(v) ? `<time datetime="${escapeHtml(iso(v))}">${readableDate(v)}</time>` : '')

/** A tag's folder under tags/: lowercase, each run of other characters one hyphen. */
export const tagSlug = (tag: string) => tag.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
const tagsOf = (d: SiteDocument) => (Array.isArray(d.value.tags) ? d.value.tags.filter((x): x is string => typeof x === 'string' && tagSlug(x) !== '') : [])

/** The site's files, path to text. Only notes whose `site` is this publication are included. */
export function buildSite(input: SiteInput): Map<string, string> {
  const pub = input.publication
  const name = String(pub.value.name ?? 'Untitled publication')
  const theme = pub.value.basicTheme as Record<string, unknown> | undefined
  const base = String(pub.value.url ?? '').replace(/\/+$/, '')
  // Oldest first, for previous and next; the index reads it backwards.
  const docs = input.documents
    .filter((d) => d.value.site === pub.uri)
    .sort((a, b) => String(a.value.publishedAt ?? '').localeCompare(String(b.value.publishedAt ?? '')))
  const where = new Map(docs.map((d) => [d.uri, pagePath(d)]))
  const titleOf = (d: SiteDocument) => String(d.value.title ?? 'Untitled')
  const files = new Map<string, string>()

  files.set('.well-known/site.standard.publication', pub.uri)

  const listItem = (d: SiteDocument, href: string) => {
    const description = typeof d.value.description === 'string' && d.value.description.trim()
      ? `<p>${escapeHtml(d.value.description)}</p>` : ''
    return `<li><a href="${href}">${escapeHtml(titleOf(d))}</a> <span class="muted">${time(d.value.publishedAt)}</span>${description}</li>`
  }

  docs.forEach((d, i) => {
    const path = where.get(d.uri)!
    const up = '../'.repeat(path.split('/').length)
    const title = titleOf(d)
    const content = d.value.content as Content | undefined
    const html = content?.$type === 'pub.leaflet.content' ? contentToHtml(content, (u) => (where.has(u) ? `${up}${where.get(u)}/` : null)) : ''
    const tags = tagsOf(d)
    const header = [
      `<h1>${escapeHtml(title)}</h1>`,
      `<p class="muted">${escapeHtml(name)}${time(d.value.publishedAt) ? ` · Published ${time(d.value.publishedAt)}` : ''}${time(d.value.updatedAt) ? ` · Last tended ${time(d.value.updatedAt)}` : ''}</p>`,
      // Not muted: links need their full colour to stay readable (4.5:1) against the page.
      tags.length ? `<p class="tags">${tags.map((t) => `<a href="${up}tags/${tagSlug(t)}/">#${escapeHtml(t)}</a>`).join(' ')}</p>` : '',
    ].filter(Boolean).join('\n')
    const prev = docs[i - 1], next = docs[i + 1]
    const nav = [
      prev ? `<p>Previous: <a href="${up}${where.get(prev.uri)}/">${escapeHtml(titleOf(prev))}</a></p>` : '',
      next ? `<p>Next: <a href="${up}${where.get(next.uri)}/">${escapeHtml(titleOf(next))}</a></p>` : '',
    ].filter(Boolean).join('\n')
    files.set(`${path}/index.html`, page({
      title: `${title} · ${name}`, siteName: name, home: up, theme,
      head: `<link rel="site.standard.document" href="${escapeHtml(d.uri)}">${base ? `\n<link rel="canonical" href="${escapeHtml(`${base}/${path}`)}">` : ''}`,
      body: `<article>\n${header}\n${html}\n</article>${nav ? `\n<nav class="prev-next" aria-label="More posts">\n${nav}\n</nav>` : ''}`,
    }))
  })

  const newest = [...docs].reverse()
  const tagNames = new Map<string, string>()
  for (const d of docs) for (const t of tagsOf(d)) if (!tagNames.has(tagSlug(t))) tagNames.set(tagSlug(t), t)
  for (const [slug, tag] of tagNames) {
    const tagged = newest.filter((d) => tagsOf(d).some((t) => tagSlug(t) === slug))
    files.set(`tags/${slug}/index.html`, page({
      title: `#${tag} · ${name}`, siteName: name, home: '../../', theme, head: '',
      body: `<h1>#${escapeHtml(tag)}</h1>\n<ul class="notes">\n${tagged.map((d) => listItem(d, `../../${where.get(d.uri)}/`)).join('\n')}\n</ul>`,
    }))
  }

  const description = typeof pub.value.description === 'string' ? `<p>${escapeHtml(pub.value.description)}</p>\n` : ''
  files.set('index.html', page({
    title: name, siteName: name, home: null, theme,
    head: `<link rel="site.standard.publication" href="${escapeHtml(pub.uri)}">`,
    body: `<h1>${escapeHtml(name)}</h1>\n${description}${newest.length ? `<ul class="notes">\n${newest.map((d) => listItem(d, `./${where.get(d.uri)}/`)).join('\n')}\n</ul>` : '<p class="muted">Nothing published here yet.</p>'}`,
  }))
  return files
}
