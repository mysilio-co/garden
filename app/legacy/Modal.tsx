'use client'

// The legacy app's Modal (components/Modal.jsx), with the frame its modals drew inside it
// (modals/NewItem.jsx): a my-green title bar with a close button, rows of px-6 py-5, and a gray-50 footer
// with the buttons on the right. Headless UI 2's names stand in for 1's. Two changes, both behaviour: the
// close mark is a button, so a keyboard reaches it, and the panel scrolls inside itself, so a tall dialog on
// a short screen keeps its title bar and buttons in reach. "dialog" is a hook for the tests and carries no style.
import { Fragment, useEffect, useRef, type ReactNode } from 'react'
import { Dialog, DialogPanel, DialogTitle, Transition, TransitionChild } from '@headlessui/react'
import { Close } from './icons'

export default function Modal({ open, onClose, title, titleId, footer, children }: {
  open: boolean; onClose: () => void; title: ReactNode; titleId?: string; footer?: ReactNode; children: ReactNode
}) {
  // The first focus may land on a button in the footer; the panel still opens at its top.
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    let id = requestAnimationFrame(() => { id = requestAnimationFrame(() => panel.current?.scrollTo({ top: 0 })) })
    return () => cancelAnimationFrame(id)
  }, [open, title])
  return (
    <Transition show={open} as={Fragment}>
      <Dialog as="div" onClose={onClose} className="fixed z-50 inset-0 overflow-y-auto">
        <div className="flex flex-col items-center justify-center min-h-screen px-4 text-center sm:p-0">
          <TransitionChild as={Fragment} enter="ease-out duration-300" enterFrom="opacity-0" enterTo="opacity-100"
            leave="ease-in duration-200" leaveFrom="opacity-100" leaveTo="opacity-0">
            <div className="fixed inset-0 bg-black bg-opacity-20 transition-opacity backdrop-filter backdrop-blur-lg" aria-hidden="true" />
          </TransitionChild>
          <TransitionChild as={Fragment} enter="ease-out duration-300" enterFrom="opacity-0 translate-y-4 sm:translate-y-0 sm:scale-95"
            enterTo="opacity-100 translate-y-0 sm:scale-100" leave="ease-in duration-200" leaveFrom="opacity-100 translate-y-0 sm:scale-100"
            leaveTo="opacity-0 translate-y-4 sm:translate-y-0 sm:scale-95">
            <DialogPanel ref={panel} className="dialog inline-block my-4 max-h-[calc(100vh-2rem)] overflow-y-auto bg-white rounded-lg text-left shadow-xl transform transition-all sm:align-middle sm:max-w-full sm:w-5/6">
              <div className="mx-auto rounded-lg bg-white flex flex-col items-stretch">
                <div className="flex flex-row justify-between items-start gap-4 self-stretch p-6 bg-my-green">
                  <DialogTitle id={titleId} className="text-white font-semibold">{title}</DialogTitle>
                  <button type="button" onClick={onClose} aria-label="Close" className="flex-grow-0 flex-shrink-0">
                    <Close className="text-white h-6 w-6" />
                  </button>
                </div>
                <div className="px-6 py-5 space-y-4 text-gray-900">{children}</div>
                {footer ? <div className="py-5 bg-gray-50 flex flex-row flex-wrap justify-end items-center gap-1 px-6">{footer}</div> : null}
              </div>
            </DialogPanel>
          </TransitionChild>
        </div>
      </Dialog>
    </Transition>
  )
}
