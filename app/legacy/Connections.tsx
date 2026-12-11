'use client'

// The legacy app's ConnectionsPanel, ConnectionsTabs and Label (components/ConnectionsPanel.jsx,
// ConnectionsTabs.jsx, Label.jsx), with their markup and classes, and the action column from NotePage.jsx that
// opens it. The panel is an aside named Connections. The current tab carries aria-current (legacy read it from a
// field its tabs never set). Legacy's cover-image button isn't here: notes have no cover picture yet.
import { Fragment, useState } from 'react'
import { Transition } from '@headlessui/react'
import { ShareIcon, XIcon } from '@heroicons/react/outline'
import type { Note } from '@/lib/store'

const tabs = [
  { name: 'Links', slug: 'links', currentClassName: 'bg-my-green' },
  { name: 'Tags', slug: 'tags', currentClassName: 'bg-my-orange' },
] as const
type Tab = (typeof tabs)[number]['slug']

export function Label({ className = '', children }: { className?: string; children: React.ReactNode }) {
  return (
    <span className={`whitespace-nowrap text-sm px-3 py-2 rounded-full ring-1 ring-inset ring-gray-300 hover:ring-my-orange hover:shadow-label ${className}`}>
      {children}
    </span>
  )
}

function ConnectionsTabs({ active, onChange }: { active: Tab; onChange: (t: Tab) => void }) {
  return (
    <div>
      <div className="sm:hidden">
        <label htmlFor="tabs" className="sr-only">Select a tab</label>
        <select id="tabs" name="tabs" className="block w-full focus:ring-indigo-500 focus:border-indigo-500 border-gray-300 rounded-md"
          value={active} onChange={(e) => onChange(e.target.value as Tab)}>
          {tabs.map((tab) => <option key={tab.name} value={tab.slug}>{tab.name}</option>)}
        </select>
      </div>
      <div className="hidden sm:block">
        <nav className="flex space-x-4 bg-gray-300 p-1" aria-label="Tabs">
          {tabs.map((tab) => (
            <button key={tab.name} type="button"
              className={`${active === tab.slug ? `text-white ${tab.currentClassName}` : 'text-gray-50'} leading-4 px-3 py-2 font-medium text-sm rounded-md`}
              onClick={() => onChange(tab.slug)} aria-current={active === tab.slug ? 'page' : undefined}>
              {tab.name}
            </button>
          ))}
        </nav>
      </div>
    </div>
  )
}

const NoteLink = ({ note, open }: { note: Note; open: (n: Note) => void }) => (
  <a href={`#/note/${note.rkey}`} onClick={(e) => { e.preventDefault(); open(note) }}>
    <Label>{note.title || 'Untitled'}</Label>
  </a>
)

// It takes the ref the slide's Transition hands it, as legacy's forwardRef did (a plain prop in React 19).
export function ConnectionsPanel({ title, linksFrom, namesFrom = [], linksTo, tags, open, openName = () => {}, openTag, onClose, className = '', ref }: {
  ref?: React.Ref<HTMLElement>
  title: string; linksFrom: Note[]; linksTo: Note[]; tags: string[]
  namesFrom?: string[] // [[title]] links to titles with no note, a pill each to the title's address, as legacy's LinkToItem
  open: (n: Note) => void; openName?: (name: string) => void; openTag: (tag: string) => void; onClose: () => void; className?: string
}) {
  const [activeTab, setActiveTab] = useState<Tab>('links')
  return (
    <aside ref={ref} aria-label="Connections" className={`flex flex-col ${className}`}>
      <div className="flex flex-row gap-4 justify-between items-center p-4 bg-gray-100">
        <h3 className="font-bold text-gray-500 leading-7 text-2xl">Connections</h3>
        <button type="button" onClick={onClose}
          className="ml-1 flex items-center justify-center h-6 w-6 rounded-full focus:outline-none ring-1 ring-inset ring-gray-500 hover:ring-gray-400 text-gray-500 hover:text-gray-400">
          <span className="sr-only">Close connections panel</span>
          <XIcon className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <ConnectionsTabs active={activeTab} onChange={setActiveTab} />
      {activeTab === 'links' ? (
        <div className="p-6">
          <h4 className="text-lg mb-2">links from {title}</h4>
          <div className="flex flex-row flex-wrap gap-3">
            {linksFrom.map((n) => <NoteLink key={n.key} note={n} open={open} />)}
            {namesFrom.map((name) => (
              <a key={`name:${name}`} href={`#/title/${encodeURIComponent(name)}`} onClick={(e) => { e.preventDefault(); openName(name) }}><Label>{name}</Label></a>
            ))}
          </div>
          <h4 className="text-lg mt-4 mb-2">links to {title}</h4>
          <div className="flex flex-row flex-wrap gap-3">
            {linksTo.map((n) => <NoteLink key={n.key} note={n} open={open} />)}
          </div>
        </div>
      ) : (
        <div className="p-6">
          {tags.map((t) => (
            <div key={t}>
              <a href={`#/`} className="text-my-green" onClick={(e) => { e.preventDefault(); openTag(t) }}>#{t}</a>
            </div>
          ))}
        </div>
      )}
    </aside>
  )
}

// NotePage.jsx's layout, its markup and classes as they were: the gray-100 column at the page's top right while
// the panel is closed (the cover image button, then the connections), the note's cover under the header, and the panel beside the note from sm (above it below sm, flex-col-reverse), sliding in
// from the right, with the note in mx-10 grow. From sm to md the panel is w-full and shrink-0, so the note keeps
// only its content's narrowest width (the toolbar's, 364 px) and the panel runs past the right edge, as legacy's did.
export function WithConnections({ panelOpen, setPanelOpen, panel, coverButton, cover, children }: {
  panelOpen: boolean; setPanelOpen: (open: boolean) => void; panel: React.ReactNode
  coverButton?: React.ReactNode; cover?: React.ReactNode; children: React.ReactNode
}) {
  const slide = {
    enter: 'transform transition ease-in-out duration-500 sm:duration-700', enterFrom: 'translate-x-full', enterTo: 'translate-x-0',
    leave: 'transform transition ease-in-out duration-500 sm:duration-700', leaveFrom: 'translate-x-0', leaveTo: 'translate-x-full',
  }
  return (
    <div className="relative">
      <Transition show={!panelOpen} as={Fragment} {...slide}>
        <div className="absolute top-0 right-0 text-gray-500 bg-gray-100 rounded-bl-lg z-40 flex flex-col">
          {coverButton}
          <button type="button" aria-label="Show connections" onClick={() => setPanelOpen(true)}
            className="w-10 h-10 flex flex-row items-center justify-center hover:text-gray-400">
            <ShareIcon className="w-6 h-6 pointer-events-none" aria-hidden="true" />
          </button>
        </div>
      </Transition>
      {cover ? <div>{cover}</div> : null}
      <div className="flex flex-col-reverse sm:flex-row w-full">
        <div className="mx-10 grow">{children}</div>
        <Transition show={panelOpen} as={Fragment} {...slide}>
          {panel}
        </Transition>
      </div>
    </div>
  )
}
