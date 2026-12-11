'use client'

// The legacy app's left-nav layout (legacy/components/DynamicLeftNavLayout.jsx and DefaultHeader.jsx), with
// its markup and class names as they were. What changed is the wiring: the nav items, the sidebar's lower
// part and the header's actions come from Garden, and Headless UI 2's names stand in for 1's. Extra class
// names (garden-side, garden-main, garden-bar) are hooks for the tests and carry no style.
import { Fragment, useState, type ComponentType, type ReactNode, type SVGProps } from 'react'
import { Dialog, DialogPanel, Popover, PopoverButton, PopoverPanel, Transition, TransitionChild } from '@headlessui/react'
import { MenuIcon, XIcon } from '@heroicons/react/outline'
import { AddCircle, Avatar } from './icons'

export interface NavItem {
  name: string
  icon?: ComponentType<SVGProps<SVGSVGElement>>
  current?: boolean
  onClick?: () => void
  subItems?: NavItem[]
}

function classNames(...classes: (string | false | undefined)[]) {
  return classes.filter(Boolean).join(' ')
}

function navItemClasses(item: NavItem, { hover = false, subItem = false } = {}) {
  return classNames(
    item.current ? 'bg-gray-400 text-gray-200' : `text-gray-200 ${hover ? 'hover:bg-gray-50 hover:text-gray-900' : ''}`,
    `group flex items-center ${subItem ? 'ml-4 px-2 text-sm' : 'px-2 py-2 text-base'} font-medium rounded-md`,
  )
}

function navItemIconClasses(item: NavItem, { hover = false } = {}) {
  return classNames(item.current ? 'text-gray-500' : `text-gray-400 ${hover ? 'group-hover:text-gray-500' : ''}`, 'mr-4 h-6 w-6')
}

function NavigationItem({ item, subItem = false }: { item: NavItem; subItem?: boolean }) {
  return (
    <>
      <button type="button" className={classNames(navItemClasses(item, { hover: true, subItem }), 'w-full text-left')}
        aria-current={item.current ? 'page' : undefined} onClick={item.onClick}>
        {item.icon ? <item.icon className={navItemIconClasses(item, { hover: true })} aria-hidden="true" /> : null}
        {item.name}
      </button>
      {item.subItems?.map((s, i) => <NavigationItem key={i} item={s} subItem={true} />)}
    </>
  )
}

// legacy EllipsesMenu: privacy and terms aren't pages of this app yet, so the menu holds log out alone.
function EllipsesMenu({ logout, className = '' }: { logout: () => void; className?: string }) {
  return (
    <Popover className={`relative ${className}`}>
      <PopoverButton className="outline-none focus:outline-none" aria-label="Account menu">
        <div className="rounded-full border h-8 w-8 text-gray-200">
          <span className="align-top relative -top-1">...</span>
        </div>
      </PopoverButton>
      <PopoverPanel className="absolute w-36 bottom-8 right-0 z-40 rounded-md overflow-hidden shadow-lg bg-white ring-1 ring-black ring-opacity-5">
        <button type="button" className="menu-item" role="menuitem" onClick={logout}>log out</button>
      </PopoverPanel>
    </Popover>
  )
}

// legacy AvatarSection: the person's handle stands where their profile name was.
function AvatarSection({ name, logout, className = '' }: { name: string; logout: () => void; className?: string }) {
  return (
    <div className={`flex-shrink-0 flex border-t bg-gray-500 border-gray-200 p-4 ${className}`}>
      <div className="flex-1 group block min-w-0">
        <div className="flex items-center">
          <div><Avatar className="w-12 h-12 object-cover" /></div>
          <div className="ml-3 min-w-0">
            <p className="text-sm font-medium text-gray-300 truncate garden-who" title={name}>{name}</p>
          </div>
        </div>
      </div>
      <EllipsesMenu logout={logout} className="self-center" />
    </div>
  )
}

function Logo({ onHome }: { onHome: () => void }) {
  return (
    <div className="flex-shrink-0 px-4 relative w-52">
      <a href="#/" onClick={(e) => { e.preventDefault(); onHome() }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/img/logo-and-text.png" alt="Mysilio" className="w-full h-auto" />
      </a>
    </div>
  )
}

function SidebarBody({ navigation, below, onHome }: { navigation: NavItem[]; below?: ReactNode; onHome: () => void }) {
  return (
    <>
      <Logo onHome={onHome} />
      <nav className="mt-5 flex-1" aria-label="Sections">
        <div className="px-2 space-y-1">
          {navigation.map((item, i) => <NavigationItem key={i} item={item} />)}
        </div>
      </nav>
      {below ? <div className="px-2 mt-4 garden-side-below">{below}</div> : null}
    </>
  )
}

export default function LeftNavLayout({ navigation, below, pageTitle, actions, header, name, logout, onHome, wide = false, bare = false, children }: {
  navigation: NavItem[]
  below?: ReactNode // the sidebar's lower part: search, the note list, and so on
  pageTitle: string
  actions?: ReactNode // the header's right side: New note
  header?: (openSidebar: () => void) => ReactNode // a page's own header in place of the default, as legacy's HeaderComponent
  name: string
  logout: () => void
  onHome: () => void
  wide?: boolean // the page takes the full width, as legacy's garden page of cards did
  bare?: boolean // the page lays itself out from the main area's edges, as legacy's note page did
  children: ReactNode
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  return (
    <div className="h-screen flex relative">
      <Transition show={sidebarOpen} as={Fragment}>
        <Dialog as="div" className="fixed inset-0 flex z-40 lg:hidden" onClose={setSidebarOpen}>
          <TransitionChild as={Fragment} enter="transition-opacity ease-linear duration-300" enterFrom="opacity-0" enterTo="opacity-100"
            leave="transition-opacity ease-linear duration-300" leaveFrom="opacity-100" leaveTo="opacity-0">
            <div className="fixed inset-0 bg-gray-600 bg-opacity-75" aria-hidden="true" />
          </TransitionChild>
          <TransitionChild as={Fragment} enter="transition ease-in-out duration-300 transform" enterFrom="-translate-x-full" enterTo="translate-x-0"
            leave="transition ease-in-out duration-300 transform" leaveFrom="translate-x-0" leaveTo="-translate-x-full">
            {/* Headless UI 2 closes a dialog on a click outside its DialogPanel, and focuses the element marked
                data-autofocus: 1 did both for legacy's plain div, by the overlay and the first focusable. */}
            <DialogPanel className="relative flex-1 flex flex-col max-w-xs w-full bg-gray-500 border-r border-gray-200 focus:outline-none">
              <div className="absolute top-0 right-0 -mr-12 pt-2">
                <button type="button" data-autofocus className="ml-1 flex items-center justify-center h-10 w-10 rounded-full focus:outline-none focus:ring-2 focus:ring-inset focus:ring-white"
                  onClick={() => setSidebarOpen(false)}>
                  <span className="sr-only">Close sidebar</span>
                  <XIcon className="h-6 w-6 text-white" aria-hidden="true" />
                </button>
              </div>
              <div className="flex-1 h-0 pt-5 pb-4 overflow-y-auto">
                {/* Anything chosen in the drawer (a section, a note, compost) closes it, as the nav items do. */}
                <div onClick={(e) => { if ((e.target as HTMLElement).closest('button, a')) setSidebarOpen(false) }}>
                  <SidebarBody navigation={navigation} below={below} onHome={onHome} />
                </div>
              </div>
              <AvatarSection className="z-20" name={name} logout={logout} />
            </DialogPanel>
          </TransitionChild>
          <div className="flex-shrink-0 w-14" aria-hidden="true">{/* Force sidebar to shrink to fit close icon */}</div>
        </Dialog>
      </Transition>

      {/* Static sidebar for desktop */}
      <div className="min-h-full hidden lg:flex lg:flex-shrink-0 z-10 garden-side">
        <div className="flex flex-col w-64">
          <div className="flex-1 flex flex-col min-h-0 bg-gray-500 border-r border-gray-200">
            <div className="flex-1 flex flex-col pb-4 overflow-y-auto">
              <SidebarBody navigation={navigation} below={below} onHome={onHome} />
            </div>
            <AvatarSection name={name} logout={logout} />
          </div>
        </div>
      </div>

      <div className="h-full flex flex-col min-w-0 flex-1 overflow-y-scroll">
        {/* legacy DefaultHeader's title, laid out as legacy GardenHeader lays out its actions: one row from sm,
            and below sm the title row (with the menu button) above the actions. The menu button shows up to lg,
            where the sidebar appears (legacy hid it from sm, which left no way to the sidebar from sm to lg). */}
        {header ? header(() => setSidebarOpen(true)) : <div className="garden-bar">
          <div className="min-h-12 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-header-gradient px-6 py-1.5">
            <div className="flex justify-between items-center min-w-0">
              <div className="text-white text-2xl font-black truncate">{pageTitle}</div>
              <button type="button" className="sm:hidden flex-shrink-0 -mr-3 h-12 w-12 inline-flex items-center justify-center rounded-md text-gray-200 hover:text-white"
                onClick={() => setSidebarOpen(true)}>
                <span className="sr-only">Open sidebar</span>
                <MenuIcon className="h-6 w-6" aria-hidden="true" />
              </button>
            </div>
            {/* Below sm the actions row is the screen's width: search shrinks to fit, New keeps its size. */}
            <div className="flex flex-row items-center gap-2 pb-1.5 sm:pb-0 w-full sm:w-auto min-w-0">
              {actions}
              <button type="button" className="hidden sm:inline-flex lg:hidden flex-shrink-0 -mr-3 h-12 w-12 items-center justify-center rounded-md text-gray-200 hover:text-white"
                onClick={() => setSidebarOpen(true)}>
                <span className="sr-only">Open sidebar</span>
                <MenuIcon className="h-6 w-6" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>}
        <div className="h-full flex-1 relative z-0 flex">
          <main className={`h-full flex-1 relative z-0 focus:outline-none xl:order-last garden-main${wide ? ' garden-main-wide' : ''}${bare ? ' garden-main-bare' : ''}`}>{children}</main>
        </div>
      </div>
    </div>
  )
}

// legacy GardenHeader's "New" button. `exact` keeps its classes as they were, for GardenHeader; without it New
// keeps its size in the default header's stacked row below sm.
export function NewButton({ onClick, exact = false }: { onClick: () => void; exact?: boolean }) {
  return (
    <button type="button" aria-label="New note" onClick={onClick}
      className={`${exact ? 'w-full' : 'flex-shrink-0'} inline-flex justify-center items-center rounded-full h-10 px-4 py-2 bg-white bg-opacity-10 text-sm font-medium text-white hover:bg-opacity-20 hover:shadow-btn focus:outline-none`}>
      <span>New</span>
      <AddCircleIconInline />
    </button>
  )
}

const AddCircleIconInline = () => <AddCircle className="-mr-1 ml-2 h-4 w-4" />
