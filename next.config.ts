import type { NextConfig } from 'next'
// @ts-expect-error: a plain ES module shared with the build scripts
import { siteOrigin } from './scripts/site-origin.mjs'

// GARDEN_HARNESS=1 builds the browser tests' page (app/harness/page.harness.tsx) into out-harness/.
// Without it that page isn't built, so it never ships.
const harness = process.env.GARDEN_HARNESS === '1'

// SITE_PUBLICATION=at://<did>/site.standard.publication/<rkey> builds a publication's own site instead of
// Garden: server routes (app/[[...slug]]/route.site.ts) that read the publication live from its PDS. It runs
// with `next start`, not as static files, so new articles show without a build.
const site = !!process.env.SITE_PUBLICATION
const siteConfig: NextConfig = {
  pageExtensions: ['site.ts'],
  distDir: '.next-site',
  trailingSlash: true,
  env: { SITE_BUILD_ID: String(Date.now()) },
  // Its own TypeScript config: Garden's generated route types don't apply to the site's routes.
  typescript: { tsconfigPath: 'tsconfig.site.json' },
}

const gardenConfig: NextConfig = {
  // Everything runs in the browser and talks to the PDS directly, so the app is static files.
  output: 'export',
  pageExtensions: harness ? ['harness.tsx', 'tsx', 'ts'] : ['tsx', 'ts'],
  ...(harness ? { distDir: 'out-harness' } : {}),
  images: { unoptimized: true },
  env: {
    NEXT_PUBLIC_SITE_ORIGIN: siteOrigin(),
    // Who turns a handle into a DID. bsky.social sees the handle and the visitor's address; a PDS
    // Ian runs can take its place here.
    NEXT_PUBLIC_HANDLE_RESOLVER: process.env.HANDLE_RESOLVER ?? 'https://bsky.social',
    // Only for the local test rig: its PLC directory and plain-HTTP PDS.
    NEXT_PUBLIC_PLC_DIRECTORY: process.env.PLC_DIRECTORY ?? '',
    NEXT_PUBLIC_ALLOW_HTTP: process.env.ALLOW_HTTP ?? '',
  },
}

const config = site ? siteConfig : gardenConfig
export default config
