import { getTree, type Fetcher } from './tangled'

export const PREVIEW_POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:"
export const PREVIEW_SANDBOX = ''

const MAX_PAGES = 200
const MAX_FOLDERS = 60
const MAX_INLINED_BYTES = 8_000_000

const TYPES: Record<string, string> = {
  css: 'text/css', html: 'text/html', htm: 'text/html', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
}

export type SiteFiles = { read: (path: string) => Promise<Uint8Array | null> }

export type Preview = { html: string; page: string; missing: string[] }

export function typeOf(path: string): string {
  return TYPES[path.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream'
}

export function resolvePath(from: string, ref: string): string | null {
  const raw = ref.trim()
  if (!raw || raw.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('//')) return null
  const base = new URL(`https://site.invalid/${from}`)
  const url = new URL(raw, base)
  if (url.host !== 'site.invalid') return null
  let path: string
  try { path = decodeURIComponent(url.pathname).replace(/^\/+/, '') } catch { return null }
  if (!path || path.endsWith('/')) path += 'index.html'
  return path
}

export function isExternal(ref: string): boolean {
  const raw = ref.trim()
  return /^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^data:/i.test(raw) || raw.startsWith('//')
}

export function dataUrl(bytes: Uint8Array, type: string): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:${type};base64,${btoa(binary)}`
}

const decoder = new TextDecoder('utf-8')

class Inliner {
  missing = new Set<string>()
  private bytes = 0
  private cache = new Map<string, string | null>()
  private files: SiteFiles
  constructor(files: SiteFiles) { this.files = files }

  async asData(path: string): Promise<string | null> {
    if (this.cache.has(path)) return this.cache.get(path) ?? null
    const bytes = await this.files.read(path)
    let url: string | null = null
    if (!bytes) this.missing.add(path)
    else if (this.bytes + bytes.length > MAX_INLINED_BYTES) this.missing.add(path)
    else {
      this.bytes += bytes.length
      url = typeOf(path) === 'text/css' ? dataUrl(new TextEncoder().encode(await this.css(decoder.decode(bytes), path)), 'text/css') : dataUrl(bytes, typeOf(path))
    }
    this.cache.set(path, url)
    return url
  }

  async css(text: string, from: string): Promise<string> {
    const refs = [...text.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)]
    let out = ''
    let at = 0
    for (const m of refs) {
      const path = resolvePath(from, m[2])
      const replacement = path ? await this.asData(path) : null
      out += text.slice(at, m.index) + (replacement ? `url("${replacement}")` : isExternal(m[2]) ? 'url("")' : m[0])
      if (!path && isExternal(m[2])) this.missing.add(m[2])
      at = (m.index ?? 0) + m[0].length
    }
    out += text.slice(at)
    return out.replace(/@import\s+[^;]+;/g, (rule) => { this.missing.add(rule.trim()); return '' })
  }

  async stylesheet(path: string): Promise<string | null> {
    const bytes = await this.files.read(path)
    if (!bytes) { this.missing.add(path); return null }
    return this.css(decoder.decode(bytes), path)
  }
}

export async function buildPreview(files: SiteFiles, page: string): Promise<Preview> {
  const bytes = await files.read(page)
  if (!bytes) return { html: '', page, missing: [page] }
  const doc = new DOMParser().parseFromString(decoder.decode(bytes), 'text/html')
  const inliner = new Inliner(files)

  doc.querySelectorAll('script, noscript, iframe, frame, frameset, object, embed, base, portal').forEach((el) => el.remove())
  doc.querySelectorAll('meta[http-equiv]').forEach((el) => el.remove())
  doc.querySelectorAll('form').forEach((el) => el.removeAttribute('action'))
  for (const el of doc.querySelectorAll('*')) {
    for (const attr of [...el.attributes]) if (/^on/i.test(attr.name)) el.removeAttribute(attr.name)
  }

  for (const link of [...doc.querySelectorAll('link')]) {
    const rel = (link.getAttribute('rel') ?? '').toLowerCase()
    const href = link.getAttribute('href') ?? ''
    const path = resolvePath(page, href)
    if (rel.split(/\s+/).includes('stylesheet') && path) {
      const css = await inliner.stylesheet(path)
      if (css !== null) {
        const style = doc.createElement('style')
        style.textContent = css
        link.replaceWith(style)
        continue
      }
    } else if (rel.split(/\s+/).includes('stylesheet') && isExternal(href)) inliner.missing.add(href)
    link.remove()
  }
  for (const style of doc.querySelectorAll('style')) style.textContent = await inliner.css(style.textContent ?? '', page)
  for (const el of doc.querySelectorAll('[style]')) el.setAttribute('style', await inliner.css(el.getAttribute('style') ?? '', page))

  for (const el of doc.querySelectorAll('img, source, video, audio, input[type=image]')) {
    el.removeAttribute('srcset')
    for (const name of ['src', 'poster']) {
      const value = el.getAttribute(name)
      if (!value || /^data:/i.test(value)) continue
      const path = resolvePath(page, value)
      const data = path ? await inliner.asData(path) : null
      if (data) el.setAttribute(name, data)
      else { if (isExternal(value)) inliner.missing.add(value); el.removeAttribute(name) }
    }
  }
  for (const el of doc.querySelectorAll('image, use')) {
    for (const name of ['href', 'xlink:href']) {
      const value = el.getAttribute(name)
      if (!value || value.startsWith('#') || /^data:/i.test(value)) continue
      const path = resolvePath(page, value)
      const data = path ? await inliner.asData(path) : null
      if (data) el.setAttribute(name, data)
      else el.removeAttribute(name)
    }
  }

  for (const a of doc.querySelectorAll('a[href], area[href]')) {
    const href = a.getAttribute('href') ?? ''
    if (href.startsWith('#')) continue
    const path = resolvePath(page, href)
    if (path) a.setAttribute('data-page', path)
    a.removeAttribute('href')
    a.removeAttribute('target')
  }

  const head = doc.head ?? doc.documentElement.insertBefore(doc.createElement('head'), doc.body)
  const policy = doc.createElement('meta')
  policy.setAttribute('http-equiv', 'Content-Security-Policy')
  policy.setAttribute('content', PREVIEW_POLICY)
  head.insertBefore(policy, head.firstChild)
  const charset = doc.createElement('meta')
  charset.setAttribute('charset', 'utf-8')
  head.insertBefore(charset, policy)

  return { html: `<!doctype html>\n${doc.documentElement.outerHTML}`, page, missing: [...inliner.missing] }
}

export function knotFiles(knot: string, repoDid: string, commit: string, fetcher: Fetcher): SiteFiles {
  return {
    async read(path: string) {
      const params = new URLSearchParams({ repo: repoDid, ref: commit, path })
      let answer: Response
      try { answer = await fetcher(`${knot}/xrpc/org.tangled.git.getBlob?${params}`) } catch { return null }
      if (!answer.ok) return null
      return new Uint8Array(await answer.arrayBuffer())
    },
  }
}

export async function listPages(knot: string, repoDid: string, commit: string, fetcher: Fetcher): Promise<string[]> {
  const pages: string[] = []
  const folders = ['']
  for (let seen = 0; folders.length && seen < MAX_FOLDERS && pages.length < MAX_PAGES; seen++) {
    const folder = folders.shift()!
    const { entries } = await getTree(knot, repoDid, commit, folder, fetcher)
    for (const e of entries) {
      const path = folder ? `${folder}/${e.name}` : e.name
      if (e.isFolder) { if (!e.name.startsWith('.') && e.name !== 'node_modules') folders.push(path) }
      else if (/\.html?$/i.test(e.name)) pages.push(path)
    }
  }
  return pages.sort((a, b) => (a === 'index.html' ? -1 : b === 'index.html' ? 1 : a.localeCompare(b)))
}
