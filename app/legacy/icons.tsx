// From the legacy app's components/icons.jsx, as they were.
export const AddCircle = ({ className = '' }: { className?: string }) => (
  <svg className={`${className}`} fill="none" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
    <path
      d="M12 22.75C6.07 22.75 1.25 17.93 1.25 12S6.07 1.25 12 1.25 22.75 6.07 22.75 12 17.93 22.75 12 22.75zm0-20C6.9 2.75 2.75 6.9 2.75 12S6.9 21.25 12 21.25s9.25-4.15 9.25-9.25S17.1 2.75 12 2.75z"
      fill="currentColor"
    />
    <path d="M16 12.75H8c-.41 0-.75-.34-.75-.75s.34-.75.75-.75h8c.41 0 .75.34.75.75s-.34.75-.75.75z" fill="currentColor" />
    <path d="M12 16.75c-.41 0-.75-.34-.75-.75V8c0-.41.34-.75.75-.75s.75.34.75.75v8c0 .41-.34.75-.75.75z" fill="currentColor" />
  </svg>
)

export const AvatarIcon = (props: React.SVGProps<SVGSVGElement>) => (
  <svg fill="currentColor" viewBox="0 0 24 24" {...props}>
    <path d="M24 20.993V24H0v-2.996A14.977 14.977 0 0112.004 15c4.904 0 9.26 2.354 11.996 5.993zM16.002 8.999a4 4 0 11-8 0 4 4 0 018 0z" />
  </svg>
)

// From components/Avatar.jsx: no picture yet on AT Protocol profiles here, so the icon.
export function Avatar({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-block rounded-full overflow-hidden bg-gray-100 cursor-pointer border-2 border-white ${className}`}>
      <AvatarIcon className="h-full w-full text-gray-300" />
    </span>
  )
}
