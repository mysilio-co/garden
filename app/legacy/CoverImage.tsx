'use client'

import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { Dialog, DialogPanel, Transition, TransitionChild } from '@headlessui/react'
import Cropper, { type ReactCropperElement } from 'react-cropper'
import { UploadImage } from './icons'

function Modal({ children, open, onClose }: { children: ReactNode; open: boolean; onClose: () => void }) {
  return (
    <Transition show={open} as={Fragment}>
      <Dialog as="div" onClose={onClose} className="fixed z-50 inset-0 overflow-y-auto">
        <div className="flex flex-col items-center justify-center min-h-screen px-4 pb-20 text-center sm:block sm:p-0">
          <TransitionChild as={Fragment} enter="ease-out duration-300" enterFrom="opacity-0" enterTo="opacity-100"
            leave="ease-in duration-200" leaveFrom="opacity-100" leaveTo="opacity-0">
            <div className="fixed inset-0 bg-black bg-opacity-20 transition-opacity backdrop-filter backdrop-blur-lg" aria-hidden="true"
              onClick={(e) => { e.stopPropagation(); onClose() }} />
          </TransitionChild>
          <TransitionChild as={Fragment} enter="ease-out duration-300" enterFrom="opacity-0 translate-y-4 sm:translate-y-0 sm:scale-95"
            enterTo="opacity-100 translate-y-0 sm:scale-100" leave="ease-in duration-200" leaveFrom="opacity-100 translate-y-0 sm:scale-100"
            leaveTo="opacity-0 translate-y-4 sm:translate-y-0 sm:scale-95">
            <DialogPanel className="inline-block align-bottom bg-white rounded-lg text-left overflow-hidden shadow-xl transform transition-all sm:my-8 sm:align-middle sm:max-w-full sm:w-5/6">
              {children}
            </DialogPanel>
          </TransitionChild>
        </div>
      </Dialog>
    </Transition>
  )
}

function UploadFileButton({ className, onFileChanged, autoFocus = false }: { className: string; onFileChanged: (f: File) => void; autoFocus?: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null)
  return (
    <>
      <button type="button" className={className} onClick={() => inputRef.current?.click()} {...(autoFocus ? { 'data-autofocus': true } : {})}>
        pick a file
      </button>
      <input ref={inputRef} accept="image/*" style={{ display: 'none' }} type="file"
        onChange={(e) => { const f = e.target.files && e.target.files[0]; if (f) onFileChanged(f) }} />
    </>
  )
}

function ImageEditingModule({ src, onSave, onClose }: { src: string; onSave: (canvas: HTMLCanvasElement) => Promise<void>; onClose: () => void }) {
  const [saving, setSaving] = useState(false)
  const cropperRef = useRef<ReactCropperElement>(null)
  const save = async () => {
    const cropper = cropperRef.current?.cropper
    if (!cropper) return
    setSaving(true)
    await onSave(cropper.getCroppedCanvas())
    setSaving(false)
  }
  return (
    <div className="p-4">
      <Cropper ref={cropperRef} src={src} autoCropArea={1} viewMode={1} className="h-96" />
      <div className="flex flex-row p-6 justify-center">
        <button type="button" className="btn-filled btn-square btn-md mr-3" onClick={() => cropperRef.current?.cropper.rotate(90)}>
          rotate
        </button>
        {saving ? null : (
          <>
            <button type="button" className="btn-filled btn-square btn-md mr-3" onClick={save}>done editing</button>
            <button type="button" className="btn-filled btn-square btn-md" onClick={onClose}>cancel</button>
          </>
        )}
      </div>
    </div>
  )
}

const toBlob = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('the image could not be read'))), type, 1))

function ImageUploadAndEditor({ onSave, onClose }: { onSave: (image: Blob) => Promise<void> | void; onClose: () => void }) {
  const [editing, setEditing] = useState(false)
  const [originalSrc, setOriginalSrc] = useState<string>()
  const [previewSrc, setPreviewSrc] = useState<string>()
  const [croppedCanvas, setCroppedCanvas] = useState<HTMLCanvasElement>()
  const [file, setFile] = useState<File>()

  useEffect(() => {
    let objectUrl: string | undefined
    if (file) {
      objectUrl = URL.createObjectURL(file)
      setOriginalSrc(objectUrl)
      setPreviewSrc(objectUrl)
      setEditing(true)
    }
    return () => { if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [file])

  async function save() {
    if (!croppedCanvas || !file) return
    await onSave(await toBlob(croppedCanvas, file.type))
  }

  return editing && originalSrc ? (
    <ImageEditingModule src={originalSrc} onClose={onClose}
      onSave={async (canvas) => {
        setPreviewSrc(canvas.toDataURL(file?.type))
        setCroppedCanvas(canvas)
        setEditing(false)
      }} />
  ) : (
    <div className="flex flex-col h-96">
      {previewSrc && (
        <div className="flex flex-row justify-center items-center flex-grow">
          <img src={previewSrc} className="h-32 object-contain" alt="your new profile" />
        </div>
      )}
      <div className="flex flex-row justify-center items-center flex-grow-0 p-6">
        <UploadFileButton className="btn-md btn-filled btn-square mr-3" onFileChanged={setFile} autoFocus />
        {croppedCanvas && (
          <>
            <button type="button" className="btn-md btn-filled btn-square mr-3" onClick={() => setEditing(true)}>edit</button>
            <button type="button" className="btn-md btn-filled btn-square mr-3" onClick={save}>save</button>
          </>
        )}
        <button type="button" className="btn-md btn-transparent btn-square mr-3 text-gray-700" onClick={onClose}>cancel</button>
      </div>
    </div>
  )
}

/** The column's cover image button, with its dialog inside it. */
export function CoverImageButton({ onSave }: { onSave: (image: Blob) => Promise<void> | void }) {
  const [open, setOpen] = useState(false)
  const cancel = () => { setOpen(false); setOpen(true) }
  return (
    <button type="button" aria-label="Cover image" onClick={() => setOpen(true)}
      className="w-10 h-10 flex flex-row items-center justify-center hover:text-gray-400">
      <UploadImage className="w-6 h-6 pointer-events-none" aria-hidden="true" />
      <Modal open={open} onClose={() => setOpen(false)}>
        <div>
          <ImageUploadAndEditor onSave={async (image) => { await onSave(image); setOpen(false) }} onClose={cancel} />
        </div>
      </Modal>
    </button>
  )
}

/** A Blob shown as an image: its object URL. */
const urls = new WeakMap<Blob, string>()
export function useObjectUrl(blob: Blob | undefined): string | undefined {
  if (!blob) return undefined
  let url = urls.get(blob)
  if (!url) { url = URL.createObjectURL(blob); urls.set(blob, url) }
  return url
}
