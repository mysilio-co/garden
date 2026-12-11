'use client'

// From the legacy app's components/elements.jsx: Loader, its colours as they were. React 19 drops defaultProps
// on function components, so the package's default visible: true is passed here by hand. Legacy handed className
// to the package's own wrapper, which its types don't declare, so it goes on the div around it here, which
// also names what is loading for a screen reader.
import ReactLoader from 'react-loader-spinner'

export const Loader = ({ className, label }: { className?: string; label: string }) => (
  <div role="status" aria-label={label} className={className}>
    <ReactLoader visible type="MutatingDots" color="#0e90a3" secondaryColor="#579f89" height={120} width={120} />
  </div>
)
