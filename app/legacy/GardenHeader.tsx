'use client'

// The legacy app's GardenHeader (legacy/components/GardenHeader.jsx), a garden page's header, with its markup
// and class names as they were. What changed is the wiring: the title, the search and New come from Garden.
// Legacy showed the garden's author and a follow button under the title on someone else's garden; a garden
// here is always the signed-in person's own, so that row has nothing to show.
import type { ReactNode } from 'react'
import { MenuIcon } from '@heroicons/react/outline'

export default function GardenHeader({ title, openSidebar, actions }: {
  title: string
  openSidebar: () => void
  actions: ReactNode // legacy's Search and New
}) {
  return (
    <nav className="bg-my-green flex flex-col sm:flex-row justify-between relative z-30 p-4 gap-4 garden-bar">
      <div className="flex flex-col items-left gap-2">
        <div className="flex justify-between">
          <div className="text-white text-4xl font-black">{title}</div>
          <button type="button" onClick={openSidebar}
            className="inline-flex sm:hidden flex-shrink-0 h-12 w-12 items-center justify-center rounded-md text-gray-200 hover:text-white">
            <span className="sr-only">Open sidebar</span>
            <MenuIcon className="h-6 w-6" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="flex flex-row items-center gap-2 self-start">
        {actions}
        <button type="button" onClick={openSidebar}
          className="hidden sm:inline-flex lg:hidden flex-shrink-0 h-12 w-12 items-center justify-center rounded-md text-gray-200 hover:text-white">
          <span className="sr-only">Open sidebar</span>
          <MenuIcon className="h-6 w-6" aria-hidden="true" />
        </button>
      </div>
    </nav>
  )
}
