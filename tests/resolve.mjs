import { existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = new URL('../', import.meta.url)

export async function resolve(spec, ctx, next) {
  let url = null
  if (spec.startsWith('@/')) url = new URL(spec.slice(2), root)
  else if ((spec.startsWith('./') || spec.startsWith('../')) && ctx.parentURL?.startsWith('file:')) url = new URL(spec, ctx.parentURL)
  if (url && !/\.[cm]?[jt]sx?$/.test(url.pathname)) {
    for (const ext of ['.ts', '.tsx', '/index.ts']) {
      const p = fileURLToPath(url) + ext
      if (existsSync(p)) return next(pathToFileURL(p).href, ctx)
    }
  }
  return next(url ? url.href : spec, ctx)
}
