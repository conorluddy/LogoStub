import { split, requireThat } from '../contracts/index.ts'
import type { Treatment, Recipe } from '../contracts/index.ts'
import { faces, lookup } from '../catalogue/index.ts'

export const labels: Record<Treatment, string> = {
  inline: 'Inline',
  capitals: 'Spaced capitals',
  tight: 'Tight display',
  split: 'Split weight',
  italic: 'Contrasting italic',
  initial: 'Raised initial',
  fit: 'Equal-width stack',
  stack: 'Stacked',
  stepped: 'Stepped stack',
  grid: 'Square grid',
  pairing: 'Two typefaces',
  dominant: 'Dominant word',
  punctuation: 'Punctuation accent',
  numeric: 'Numeric contrast',
  inclined: 'Inclined baseline',
}
export const needsBreak = (t: Treatment) =>
  ['split', 'italic', 'fit', 'stack', 'stepped', 'pairing', 'dominant'].includes(t)
export const isStack = (t: Treatment) => ['fit', 'stack', 'stepped', 'dominant'].includes(t)
export function contrast(asset: string) {
  const face = lookup(asset)
  return faces
    .filter(
      (f) =>
        f.family === face.family &&
        f.weight !== face.weight &&
        f.italic === face.italic &&
        !f.axes.wght,
    )
    .sort((a, b) => Math.abs(b.weight - face.weight) - Math.abs(a.weight - face.weight))[0]
}
export function otherFace(asset: string, t: Treatment) {
  const face = lookup(asset)
  if (t === 'split') return contrast(asset)
  if (t === 'italic') return faces.find((f) => f.family === face.family && f.italic !== face.italic)
  if (t === 'pairing')
    return lookup(
      ['Fraunces', 'Cormorant', 'Zilla Slab'].includes(face.family) ? 'space-bold' : 'fraunces',
    )
  return face
}
export function ineligible(t: Treatment, name: string, asset: string, boundaries: number[]) {
  const chars = split(name)
  if (needsBreak(t) && !boundaries.length) return 'Confirm a word break in Generation settings.'
  if (
    t === 'grid' &&
    (![4, 9, 16].includes(chars.length) ||
      chars.some((c) => !/^[\p{L}0-9]\p{M}*$/u.test(c) || split(c.toUpperCase()).length !== 1))
  )
    return 'A square grid needs 4, 9 or 16 single letters or digits.'
  if (t === 'initial' && (chars.length < 2 || !/^\p{L}/u.test(name)))
    return 'Choose a name starting with a separate letter.'
  if (t === 'numeric' && (!/[0-9]/.test(name) || !/\p{L}/u.test(name)))
    return 'Include both digits and letters.'
  if (t === 'punctuation' && !/[\p{P}]/u.test(name)) return 'The name has no punctuation.'
  if (t === 'italic' && (lookup(asset).italic || !otherFace(asset, t)))
    return 'Choose an upright face with a real italic, such as Zilla Slab.'
  if (t === 'split' && !contrast(asset)) return 'Choose a family with two weights.'
  if (t === 'tight' && (chars.length < 2 || ['script', 'caveat'].includes(asset)))
    return 'Choose a non-joining face and at least two characters.'
  if (t === 'inclined' && chars.length < 2) return 'Inclination needs at least two characters.'
  if (t === 'capitals' && name.toLowerCase() === name.toUpperCase())
    return 'Choose letters with an uppercase form.'
  return ''
}
export function runBreaks(t: Treatment, chars: string[], boundaries: number[]) {
  if (needsBreak(t)) return boundaries
  if (t === 'initial') return [1]
  if (t === 'grid') return chars.slice(1).map((_, i) => i + 1)
  if (t === 'punctuation' || t === 'numeric') {
    const re = t === 'numeric' ? /[0-9]/ : /\p{P}/u
    return chars.map((c, i) => (i > 0 && re.test(c) !== re.test(chars[i - 1]) ? i : 0)).filter(Boolean)
  }
  return []
}
export function lineIndex(t: Treatment, i: number, n: number) {
  return t === 'grid' ? Math.floor(i / Math.sqrt(n)) : isStack(t) ? i : 0
}
export function scaleFor(t: Treatment, i: number, text: string) {
  if (t === 'initial' && !i) return 135000
  if (t === 'dominant' && i) return 63000
  if (t === 'numeric' && /\d/.test(text)) return 132000
  if (t === 'punctuation' && /\p{P}/u.test(text)) return 145000
  return 100000
}
export function checkLayout(c: Omit<Recipe, 'id'>) {
  const { treatment: t, runs } = c,
    first = runs[0],
    chars = split(c.source)
  const boundaries = runs.slice(1).map((r) => r.start)
  const breaks = runBreaks(t, chars, boundaries)
  const reason = ineligible(t, c.source, first.asset, boundaries)
  requireThat(!reason, 'LOCK_CONFLICT', reason, 'treatment')
  requireThat(
    breaks.length === boundaries.length && breaks.every((v, i) => v === boundaries[i]),
    'INVALID_INPUT',
    'Incompatible run boundaries.',
  )
  const family = lookup(first.asset).family
  for (const [i, r] of runs.entries()) {
    const face = lookup(r.asset)
    requireThat(r.line === lineIndex(t, i, chars.length), 'INVALID_INPUT', 'Invalid line number.')
    requireThat(
      t === 'pairing' && i % 2 ? face.family !== family : face.family === family,
      'LOCK_CONFLICT',
      'Incompatible family.',
    )
    if (t === 'italic')
      requireThat(face.italic === Boolean(i % 2), 'LOCK_CONFLICT', 'Use a real contrasting italic.')
    if (i && t === 'split')
      requireThat(
        r.weight !== runs[i - 1].weight,
        'LOCK_CONFLICT',
        'Split weight requires two weights.',
      )
    requireThat(
      r.scale === scaleFor(t, i, chars.slice(r.start, r.end).join('')),
      'INVALID_INPUT',
      'Incorrect scale for treatment.',
    )
  }
}
