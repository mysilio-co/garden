import type { NextConfig } from 'next'
import { siteOrigin } from './scripts/site-origin.mjs'

const harness = process.env.GARDEN_HARNESS === '1'

const site = !!process.env.SITE_PUBLICATION
const siteConfig: NextConfig = {
  pageExtensions: ['site.ts'],
  distDir: '.next-site',
  trailingSlash: true,
  env: { SITE_BUILD_ID: String(Date.now()) },
  typescript: { tsconfigPath: 'tsconfig.site.json' },
}

const gardenConfig: NextConfig = {
  output: 'export',
  pageExtensions: harness ? ['harness.tsx', 'tsx', 'ts'] : ['tsx', 'ts'],
  ...(harness ? { distDir: 'out-harness' } : {}),
  images: { unoptimized: true },
  env: {
    NEXT_PUBLIC_SITE_ORIGIN: siteOrigin(),
    NEXT_PUBLIC_HANDLE_RESOLVER: process.env.HANDLE_RESOLVER ?? 'https://bsky.social',
    NEXT_PUBLIC_PLC_DIRECTORY: process.env.PLC_DIRECTORY ?? '',
    NEXT_PUBLIC_ALLOW_HTTP: process.env.ALLOW_HTTP ?? '',
    NEXT_PUBLIC_HOSTED_KNOT: process.env.HOSTED_KNOT ?? '',
    NEXT_PUBLIC_HOSTED_SPINDLE: process.env.HOSTED_SPINDLE ?? '',
    NEXT_PUBLIC_TANGLED_API: process.env.TANGLED_API ?? '',
    NEXT_PUBLIC_SITE_STARTER: process.env.SITE_STARTER ?? '',
  },
}

const config = site ? siteConfig : gardenConfig
export default config
