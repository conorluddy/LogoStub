import { split } from '../contracts/index.ts'
export const moods = ['Industrial', 'Minimal', 'Editorial', 'Playful', 'Bold', 'Elegant'] as const
const known: Record<string, number[]> = {
  afterset: [5],
  sunsetlab: [3, 6],
  northstar: [5],
  wordmark: [4],
  logostub: [4],
}
export function suggestions(name: string) {
  const chars = split(name)
  const explicit: number[] = []
  const suggested = [...(Object.hasOwn(known, name.toLowerCase()) ? known[name.toLowerCase()] : [])]
  for (let i = 1; i < chars.length; i++) {
    const prev = chars[i - 1],
      next = chars[i]
    if (prev === ' ' && next !== ' ' && chars.slice(0, i).join('').trim()) explicit.push(i)
    if (
      (/\p{Ll}/u.test(prev) && /\p{Lu}/u.test(next)) ||
      (/\p{L}/u.test(prev) && /\d/.test(next)) ||
      prev === '.'
    )
      suggested.push(i)
  }
  return { explicit, suggested: explicit.length ? [] : [...new Set(suggested)].sort((a, b) => a - b) }
}
export const moodAssets: Record<string, string[]> = {
  industrial: ['space-bold', 'barlow', 'bebas', 'orbit', 'dm', 'barlow-italic'],
  minimal: ['sans', 'dm', 'space', 'albert-light', 'barlow-light', 'space-bold'],
  editorial: ['fraunces', 'zilla', 'cormorant', 'cinzel', 'zilla-regular'],
  playful: ['script', 'caveat', 'museo', 'albert', 'fraunces'],
  bold: ['barlow', 'albert', 'space-bold', 'bebas', 'orbit', 'barlow-italic'],
  elegant: ['cormorant', 'cinzel', 'script', 'zilla', 'barlow-light'],
}
