'use client'

// The legacy app's garden page cards (components/Cards.jsx and cards/Card.jsx), with their markup and
// classes. A card is a note: its cover image fills the card's top, or, for a note with none, legacy's green
// cover with its splash (public/note-card-splash.png, from the legacy app); no note has a description yet,
// and the author is the person's handle. "garden-cards" and "garden-card" are hooks for the tests and carry no style.
import type { Note } from '@/lib/store'
import { getRelativeTime } from '@/lib/time'
import { Avatar } from './icons'
import { useObjectUrl } from './CoverImage'

function Card({ note, handle, href, onOpen }: { note: Note; handle: string; href: string; onOpen: () => void }) {
  const depiction = useObjectUrl(note.cover)
  return (
    <li className="garden-card col-span-1 bg-white rounded-lg overflow-hidden shadow-label list-none">
      <a href={href} onClick={(e) => { e.preventDefault(); onOpen() }}>
        <div>
          <div className="h-40 border-b-4 border-gray-300 overflow-hidden">
            {depiction ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={depiction} className="object-cover w-full" alt="" />
            ) : (
              <div className="bg-gradient-to-b from-my-green to-my-dark-green">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="transform scale-150 -translate-x-16 translate-y-6 sm:translate-y-9 xl:-translate-y-2 max-w-full h-auto"
                  src="/note-card-splash.png" width="640" height="472" alt="" />
              </div>
            )}
          </div>
          <div className="h-56 flex flex-col justify-between p-6 pt-2">
            <div>
              <h3 className="text-gray-700 text-xl font-bold">{note.title || 'Untitled'}</h3>
              <div className="flex flex-col sm:flex-row sm:gap-2 pt-1">
                <Avatar border={false} className="h-5 w-5" />
                <div className="text-my-yellow text-sm">{handle}</div>
              </div>
            </div>
            <footer className="flex flex-row">
              <span className="text-my-green text-sm font-semibold mr-3">Note</span>
              <span className="text-gray-300 text-sm">Last Edited: {getRelativeTime(new Date(note.updatedAt))}</span>
            </footer>
          </div>
        </div>
      </a>
    </li>
  )
}

export default function Cards({ notes, handle, hrefOf, open }: {
  notes: Note[]; handle: string; hrefOf: (n: Note) => string; open: (n: Note) => void
}) {
  if (!notes.length) {
    return (
      <div>
        <h2 className="text-2xl mb-2">You have nothing in your garden yet. Add something using the New button in the header above.</h2>
      </div>
    )
  }
  const sorted = [...notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  return (
    <ul className="garden-cards grid grid-cols-1 gap-6 sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-3">
      {sorted.map((n) => <Card key={n.key} note={n} handle={handle} href={hrefOf(n)} onOpen={() => open(n)} />)}
    </ul>
  )
}
