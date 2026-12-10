// The legacy app's getRelativeTime (utils/time.js), as it was: "now", "5 minutes ago", "yesterday".
const units: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 24 * 60 * 60 * 1000 * 365],
  ['month', (24 * 60 * 60 * 1000 * 365) / 12],
  ['day', 24 * 60 * 60 * 1000],
  ['hour', 60 * 60 * 1000],
  ['minute', 60 * 1000],
  ['second', 1000],
]

export function getRelativeTime(d1: Date, d2: Date = new Date()): string {
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
  const elapsed = d1.getTime() - d2.getTime()
  for (const [u, ms] of units) if (Math.abs(elapsed) > ms || u === 'second') return rtf.format(Math.round(elapsed / ms), u)
  return ''
}
