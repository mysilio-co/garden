'use client'

// The legacy app's GardenPicker (legacy/components/GardenPicker.jsx), with its markup and class names as they
// were; Headless UI 2's Listbox names stand in for 1's. A garden is named by its title and keyed by its id.
import { Fragment } from 'react'
import { Label, Listbox, ListboxButton, ListboxOption, ListboxOptions, Transition } from '@headlessui/react'
import { CheckIcon, SelectorIcon } from '@heroicons/react/solid'

export interface GardenChoice { id: string; title: string }

function classNames(...classes: (string | false | undefined)[]) {
  return classes.filter(Boolean).join(' ')
}

export default function GardenPicker({ gardens, currentGarden, onChange }: {
  gardens: GardenChoice[]; currentGarden: GardenChoice; onChange: (id: string) => void
}) {
  return (
    <Listbox value={currentGarden.id} onChange={onChange}>
      {({ open }) => (
        <>
        {/* Legacy's empty label, kept: in a row with a gap it takes a gap of its own, as it did in legacy. */}
        <Label className="block text-sm font-medium text-gray-700">{/* no label for now */}</Label>
        <div className="relative">
          <ListboxButton aria-label="Garden" className="relative w-full border border-white text-white font-medium rounded-md shadow-sm pl-3 pr-10 py-1 text-left cursor-default focus:outline-none focus:ring-1 focus:ring-white focus:border-white text-xs">
            <span className="block truncate">{currentGarden.title}</span>
            <span className="absolute inset-y-0 right-0 flex items-center pr-2 pointer-events-none">
              <SelectorIcon className="h-5 w-5 text-gray-400" aria-hidden="true" />
            </span>
          </ListboxButton>
          <Transition show={open} as={Fragment} leave="transition ease-in duration-100" leaveFrom="opacity-100" leaveTo="opacity-0">
            <ListboxOptions className="absolute z-10 mt-1 bg-white shadow-lg max-h-60 rounded-md py-1 text-base ring-1 ring-black ring-opacity-5 overflow-auto focus:outline-none sm:text-sm">
              {gardens.map((garden) => (
                <ListboxOption key={garden.id} value={garden.id}
                  className={({ focus }) => classNames(focus ? 'text-white bg-my-purple' : 'text-gray-900', 'cursor-default select-none relative py-2 pl-3 pr-9')}>
                  {({ selected, focus }) => (
                    <>
                      <span className={classNames(selected ? 'font-semibold' : 'font-normal', 'block truncate')}>{garden.title}</span>
                      {selected ? (
                        <span className={classNames(focus ? 'text-white' : 'text-indigo-600', 'absolute inset-y-0 right-0 flex items-center pr-4')}>
                          <CheckIcon className="h-5 w-5" aria-hidden="true" />
                        </span>
                      ) : null}
                    </>
                  )}
                </ListboxOption>
              ))}
            </ListboxOptions>
          </Transition>
        </div>
        </>
      )}
    </Listbox>
  )
}
