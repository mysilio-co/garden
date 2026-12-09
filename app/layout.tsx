import type { Metadata, Viewport } from 'next'
import '@fontsource/montserrat/400.css'
import '@fontsource/montserrat/500.css'
import '@fontsource/montserrat/700.css'
import '@fontsource/catamaran/900.css'
import './tokens.css'
import './globals.css'

export const metadata: Metadata = {
  title: 'Mysilio Garden',
  description: 'A place for writing and learning in public, on AT Protocol.',
}

export const viewport: Viewport = { width: 'device-width', initialScale: 1 }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
