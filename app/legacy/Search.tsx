'use client'

// The legacy app's header search (legacy/components/Search.jsx), with its markup and classes. Its results
// are this garden's notes matching what's typed (titles, text and tags, as the note list filters them), headed
// by the garden's title as legacy's SearchResults was; each is a link to the note, and choosing one opens it. A
// click with Ctrl, Cmd or Shift is left to the browser, which opens the note in a new tab or window as for any link
// (choosing clears the search, which would take the link away before the browser acts on it). Headless UI 2's names stand in for 1's.
import { Fragment } from 'react'
import { Combobox, ComboboxInput, ComboboxOption, ComboboxOptions, Transition } from '@headlessui/react'

const SearchIcon = ({ className = '' }: { className?: string }) => (
  <svg className={`${className}`} fill="none" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
    <path
      fill="currentColor"
      d="M11.5 21.75c-5.65 0-10.25-4.6-10.25-10.25S5.85 1.25 11.5 1.25s10.25 4.6 10.25 10.25-4.6 10.25-10.25 10.25zm0-19c-4.83 0-8.75 3.93-8.75 8.75s3.92 8.75 8.75 8.75 8.75-3.93 8.75-8.75-3.92-8.75-8.75-8.75zM22 22.75c-.19 0-.38-.07-.53-.22l-2-2a.754.754 0 0 1 0-1.06c.29-.29.77-.29 1.06 0l2 2c.29.29.29.77 0 1.06-.15.15-.34.22-.53.22z"
    />
  </svg>
)

// Headless UI 2 chooses an option on mousedown; with Ctrl, Cmd or Shift held the press goes to the browser instead.
const toBrowser = (e: React.MouseEvent) => { if (e.ctrlKey || e.metaKey || e.shiftKey) e.stopPropagation() }

export interface SearchResult { key: string; title: string; href: string }

// `exact` keeps legacy Search.jsx's classes as they were, for GardenHeader; without it the search shrinks to
// fit the default header's stacked row below sm.
export default function Search({ search, setSearch, title, results, onSelect, exact = false }: {
  search: string; setSearch: (s: string) => void; title: string; results: SearchResult[]; onSelect: (r: SearchResult) => void; exact?: boolean
}) {
  return (
    <div className={exact ? 'flex flex-row self-center' : 'flex flex-row self-center min-w-0 flex-1 sm:flex-none'}>
      <div className={exact ? 'relative overflow-y-visible' : 'relative overflow-y-visible w-full'}>
        <Combobox value={null as SearchResult | null} onChange={(r: SearchResult | null) => { if (r) onSelect(r) }}>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
              <SearchIcon className="ipt-header-search-icon" />
            </div>
            <ComboboxInput type="search" name="search" id="search" aria-label="Search notes" placeholder="Search"
              className={exact ? 'pl-12 ipt ipt-header-search' : 'pl-12 ipt ipt-header-search w-full'} displayValue={() => search}
              onChange={(event) => setSearch(event.target.value)} />
          </div>
          {search.trim() ? (
            <Transition as={Fragment} enter="transition ease-out duration-100" enterFrom="transform opacity-0 scale-95" enterTo="transform opacity-100 scale-100"
              leave="transition ease-in duration-75" leaveFrom="transform opacity-100 scale-100" leaveTo="transform opacity-0 scale-95">
              <ComboboxOptions className="origin-top-left absolute right-0 mt-2 w-64 rounded-lg overflow-hidden shadow-menu text-xs bg-white focus:outline-none z-40">
                {results.length ? <div className="uppercase text-gray-300 text-xs mt-2.5 px-4">{title}</div> : null}
                {results.map((r) => (
                  <ComboboxOption key={r.key} value={r} as={Fragment}>
                    {({ focus }) => (
                      <a href={r.href} className={`${focus ? 'bg-gray-100 text-gray-900' : 'text-gray-700'} menu-item`}
                        onMouseDownCapture={toBrowser} onClickCapture={toBrowser}>{r.title}</a>
                    )}
                  </ComboboxOption>
                ))}
              </ComboboxOptions>
            </Transition>
          ) : null}
        </Combobox>
      </div>
    </div>
  )
}
