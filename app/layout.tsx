import type { Metadata, Viewport } from 'next'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/700.css'
import '@fontsource/catamaran/900.css'
import 'cropperjs/dist/cropper.css'
import './legacy.css'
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
