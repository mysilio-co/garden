type Kind = 'filled' | 'primary' | 'danger' | 'transparent'

export function btn(kind: Kind = 'filled', { size = 'md', disabled = false }: { size?: 'sm' | 'md'; disabled?: boolean } = {}): string {
  const base = size === 'sm' ? 'btn-sm' : 'btn-md h-10'
  if (kind === 'transparent') return `${base} btn-transparent btn-square font-medium`
  const ring = disabled ? 'ring-gray-300 text-gray-300' : kind === 'primary' ? 'ring-my-green text-my-green' : kind === 'danger' ? 'ring-ember text-ember' : ''
  return `${base} btn-filled btn-square inline-flex flex-row justify-center items-center ${ring}`.trim()
}

export const textLink = 'text-my-green hover:underline text-left'
export const inlineLink = 'text-my-green underline'
