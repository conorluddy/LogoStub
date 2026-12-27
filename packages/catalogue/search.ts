import inventory from './inventory.json' with { type: 'json' }
import profiles from './profiles.json' with { type: 'json' }
import { faces } from './index.ts'
import type { Face } from './index.ts'
const sources: Record<string, (typeof profiles)[keyof typeof profiles]> = profiles
export function profile(face: Face) {
  return sources[face.digest]
}
export function covers(face: Face, text: string) {
  const coverage = profile(face).coverage
  return [...text.normalize('NFC')].every((c) => {
    const n = c.codePointAt(0)!
    return coverage.some(([start, end]) => n >= start && n <= end)
  })
}
export function searchFonts(query = '', cursor = 0, limit = 24, available = false, text = '') {
  const match = query.trim().toLowerCase()
  const items = inventory
    .filter((f) => f.toLowerCase().includes(match))
    .map((family) => {
      const all = faces.filter((f) => f.family === family)
      const supported = all.filter((f) => !text || covers(f, text))
      return {
        family,
        assets: supported.map((f) => f.id),
        status: supported.length ? 'Available' : all.length ? 'Missing coverage' : 'Awaiting review',
      }
    })
    .filter((f) => !available || f.assets.length)
    .sort((a, b) => Number(!!b.assets.length) - Number(!!a.assets.length))
  return {
    items: items.slice(cursor, cursor + limit),
    total: items.length,
    next: cursor + limit < items.length ? cursor + limit : null,
  }
}
