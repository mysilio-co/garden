// The legacy app's buttons (components/buttons.jsx was a bare <button>; the look is in legacy.css's btn-*
// classes). These are the combinations the legacy app used:
// - filled: its usual button, as in modals/NewItem.jsx (Clear, Cancel);
// - primary: NewItem's Create, the filled button ringed and lettered in my-green, grey while disabled;
// - danger: the same with ember, the colour legacy's inputs use for an error (.ipt.error);
// - transparent: the button legacy put on its dark and gradient grounds.
type Kind = 'filled' | 'primary' | 'danger' | 'transparent'

export function btn(kind: Kind = 'filled', { size = 'md', disabled = false }: { size?: 'sm' | 'md'; disabled?: boolean } = {}): string {
  const base = size === 'sm' ? 'btn-sm' : 'btn-md h-10'
  if (kind === 'transparent') return `${base} btn-transparent btn-square font-medium`
  const ring = disabled ? 'ring-gray-300 text-gray-300' : kind === 'primary' ? 'ring-my-green text-my-green' : kind === 'danger' ? 'ring-ember text-ember' : ''
  return `${base} btn-filled btn-square inline-flex flex-row justify-center items-center ${ring}`.trim()
}

// A note's or a publication's name in a list, as legacy lettered item names: my-green, underlined on hover
// as legacy's .link is. Inside a sentence it's underlined always, so it reads as a link without its colour.
export const textLink = 'text-my-green hover:underline text-left'
export const inlineLink = 'text-my-green underline'
