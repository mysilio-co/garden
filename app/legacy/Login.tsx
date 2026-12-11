'use client'

// The legacy app's login screen (legacy/components/Login.jsx), with its markup and class names as they were.
// What changed is what AT Protocol needs: a handle stands where the identity-provider picker stood, in the
// picker's own input styles, and the form hands it to the page's sign-in. Legacy's terms line linked a terms
// page this app doesn't have; a line on where the password is asked stands in its place.
import type { FormEvent } from 'react'
import ReactLoader from 'react-loader-spinner'
import { Logo } from './logo'

// legacy components/icons.jsx ArrowCircleRight, its fill as it was.
const ArrowCircleRight = ({ className = '' }: { className?: string }) => (
  <svg className={className} viewBox="0 0 16 16" fill="currentColor" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path fill="#0E90A3"
      d="M8.5 15.167a7.173 7.173 0 0 1-7.167-7.166A7.173 7.173 0 0 1 8.5.834a7.173 7.173 0 0 1 7.167 7.167A7.173 7.173 0 0 1 8.5 15.167zm0-13.333a6.174 6.174 0 0 0-6.167 6.167c0 3.4 2.767 6.166 6.167 6.166s6.167-2.766 6.167-6.166c0-3.4-2.767-6.167-6.167-6.167z" />
    <path fill="#0E90A3"
      d="M7.66 10.853a.494.494 0 0 1-.353-.146.503.503 0 0 1 0-.707l2-2-2-2a.503.503 0 0 1 0-.707.503.503 0 0 1 .706 0l2.354 2.354a.503.503 0 0 1 0 .706l-2.354 2.354c-.1.1-.226.146-.353.146z" />
  </svg>
)

// legacy components/elements.jsx Loader, its colours as they were. React 19 drops defaultProps on function
// components, so the package's default visible: true is passed here by hand.
const Loader = ({ className }: { className?: string }) => (
  <div className={className} role="status" aria-label="Opening your server">
    <ReactLoader visible type="MutatingDots" color="#0e90a3" secondaryColor="#579f89" height={120} width={120} />
  </div>
)

export default function Login({ onSubmit, loggingIn, disabled, message, resolverHost }: {
  onSubmit: (e: FormEvent<HTMLFormElement>) => void
  loggingIn: boolean
  disabled: boolean
  message?: string
  resolverHost: string
}) {
  return (
    <div className="flex flex-row items-stretch relative h-screen w-screen overflow-hidden">
      <div className="grow relative text-left bg-gradient-to-br from-my-green via-ocean to-my-purple p-14 text-white text-sm h-full w-1/2">
        <h1>
          <div className="text-xl md:text-2xl mt-36">Welcome to</div>
          <div className="text-6xl md:text-8xl font-black -mt-2 md:-mt-6 font-wordmark">mysilio</div>
        </h1>
        <form onSubmit={onSubmit}>
          <label htmlFor="handle" className="block my-2">Which handle would you like to use to log in?</label>
          <div className="flex md:w-96">
            <div className="flex-grow pr-3 text-gray-900">
              <div className="relative">
                <input id="handle" name="handle" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false}
                  placeholder="you.bsky.social" required disabled={disabled}
                  className="w-full rounded-md border border-gray-300 bg-white py-2 pl-3 pr-10 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 sm:text-sm" />
              </div>
            </div>
            {loggingIn ? (
              <Loader className="flex flex-row justify-center" />
            ) : (
              <button type="submit" disabled={disabled}
                className="flex flex-row items-center btn-sm p-3 md:btn-md btn-filled btn-square bg-white text-my-green h-10">
                Next <ArrowCircleRight className="w-4 h-4 ml-2" />
              </button>
            )}
          </div>
          {message ? <p className="my-2 font-bold" role="status">{message}</p> : null}
          <div className="flex flex-col md:flex-row text-xs my-4">
            Your own server asks for your password, never Garden. Your handle is looked up through {resolverHost}.
          </div>
        </form>
        <Logo className="absolute top-0 left-0 -ml-44 -mt-16 transform scale-105 opacity-5 w-4/5 pointer-events-none" />
      </div>
      <div className="relative grow h-full lg:block hidden w-1/2 overflow-hidden bg-forest-landscape bg-center bg-cover">
        <div className="h-full w-full bg-gradient-to-b from-my-green via-ocean to-my-purple opacity-100 mix-blend-color"></div>
      </div>
    </div>
  )
}
