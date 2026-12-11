'use client'

// The legacy app's NoteHeader (legacy/components/NoteHeader.jsx), a note page's header, with its markup and
// class names as they were. What changed is the wiring: the title, the byline's times, the trash, the garden
// and Publish's menu come from Garden. A note here is always the signed-in person's own, so the bar is always
// legacy's own-note gradient, and the author has no profile page to link to.
import { MenuIcon } from '@heroicons/react/outline'
import { getRelativeTime } from '@/lib/time'
import Dropdown from './Dropdown'
import GardenPicker, { type GardenChoice } from './GardenPicker'
import { Avatar, Trashcan } from './icons'

function classNames(...classes: (string | false | undefined)[]) {
  return classes.filter(Boolean).join(' ')
}

export interface PublishItem { label: string; onClick: () => void }

// legacy NoteHeaderPublishDropdown: "Publish to" and its choices, in legacy's menu.
function NoteHeaderPublishDropdown({ heading, items }: { heading: string; items: PublishItem[] }) {
  return (
    <Dropdown label="Publish">
      <Dropdown.Items className="origin-top-left absolute right-0 mt-2 w-52 rounded-lg overflow-hidden shadow-menu text-xs bg-white focus:outline-none z-40">
        <div className="uppercase text-gray-300 text-xs mt-2.5 px-4">{heading}</div>
        {items.map((item) => (
          <Dropdown.Item key={item.label}>
            {({ focus }) => (
              <button type="button" className={classNames(focus ? 'bg-gray-100 text-gray-900' : 'text-gray-700', 'menu-item')} onClick={item.onClick}>
                {item.label}
              </button>
            )}
          </Dropdown.Item>
        ))}
      </Dropdown.Items>
    </Dropdown>
  )
}

// With no note (a [[title]] link to a title with none), legacy's header had no title, its Created and Last
// Edit with nothing after them, the trash, and no garden picker or Publish.
export default function NoteHeader({ title, author, createdAt, updatedAt, saving = false, onTrash, gardens, currentGarden, onMove = () => {}, publishHeading = '', publishItems = [], openSidebar }: {
  title: string
  author: string
  createdAt?: string
  updatedAt?: string
  saving?: boolean
  onTrash?: () => void // absent for a note already in the compost
  gardens?: GardenChoice[]
  currentGarden?: GardenChoice
  onMove?: (id: string) => void
  publishHeading?: string
  publishItems?: PublishItem[]
  openSidebar: () => void
}) {
  return (
    <div className="flex flex-col garden-bar">
      <nav className="bg-header-gradient b-2xl flex flex-col gap-4 md:flex-row justify-between min-h-32 p-4">
        <div className="flex flex-col items-left">
          <div className="flex justify-between">
            <div className="text-white text-4xl font-black">{title}</div>
            <button type="button" onClick={openSidebar}
              className="inline-flex md:hidden flex-shrink-0 h-12 w-12 items-center justify-center rounded-md text-gray-200 hover:text-white">
              <span className="sr-only">Open sidebar</span>
              <MenuIcon className="h-6 w-6" aria-hidden="true" />
            </button>
          </div>
          <div className="flex mt-3 h-3 text-sm text-white items-center">
            <div className="flex flex-col sm:flex-row sm:gap-2 items-center">
              <Avatar border={false} className="h-6 w-6" />
              <div className="font-bold text-my-yellow">{author}</div>
            </div>
            <div className="ml-2 opacity-50 flex flex-col sm:flex-row sm:gap-2 items-center">
              <b>Created</b>
              <span>{createdAt ? getRelativeTime(new Date(createdAt)) : null}</span>
            </div>
            <div className="ml-2 opacity-50 flex flex-col sm:flex-row sm:gap-2 items-center">
              {saving ? (
                <b>Saving...</b>
              ) : (
                <>
                  <b>Last Edit</b>
                  <span>{updatedAt ? ` ${getRelativeTime(new Date(updatedAt))}` : null}</span>
                </>
              )}
            </div>
          </div>
        </div>
        <div className="flex flex-row">
          <div className="flex flex-row h-10 gap-4 items-center">
            {onTrash ? (
              <button type="button" onClick={onTrash} className="" aria-label="Move to compost">
                <Trashcan className="h-6 w-6 text-white" />
              </button>
            ) : null}
            {gardens && currentGarden ? (
              <>
                <GardenPicker gardens={gardens} currentGarden={currentGarden} onChange={onMove} />
                <NoteHeaderPublishDropdown heading={publishHeading} items={publishItems} />
              </>
            ) : null}
            <button type="button" onClick={openSidebar}
              className="hidden md:inline-flex lg:hidden -mr-3 h-12 w-12 items-center justify-center rounded-md text-gray-200 hover:text-white">
              <span className="sr-only">Open sidebar</span>
              <MenuIcon className="h-6 w-6" aria-hidden="true" />
            </button>
          </div>
        </div>
      </nav>
    </div>
  )
}
