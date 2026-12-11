'use client'

import ReactLoader from 'react-loader-spinner'

export const Loader = ({ className, label }: { className?: string; label: string }) => (
  <div role="status" aria-label={label} className={className}>
    <ReactLoader visible type="MutatingDots" color="#0e90a3" secondaryColor="#579f89" height={120} width={120} />
  </div>
)
