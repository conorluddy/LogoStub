import type { Scene } from '../contracts/index.ts'
import { commands } from '../geometry/contours.ts'
import { limits, requireThat } from '../contracts/index.ts'
export const escapeXML = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
export function viewBox(s: Scene, padding = 0) {
  return [s.left - padding, s.top - padding, s.width + padding * 2, s.height + padding * 2].join(' ')
}
export function paths(s: Scene) {
  return s.glyphs
    .filter((g) => g.path)
    .map(
      (g, i) =>
        '<path id="glyph-' +
        i +
        '-' +
        g.cluster +
        '" transform="translate(' +
        g.x +
        ' ' +
        g.y +
        ')" d="' +
        g.path +
        '"/>',
    )
    .join('')
}
// Flatten only translations produced by this renderer. Retain one path per
// glyph so intersecting neighbours cannot cancel each other's winding.
export function flattened(s: Scene) {
  return s.glyphs
    .filter((g) => g.path)
    .map((g) => {
      const d = commands(g.path)
        .map(({ op, args }) => op + args.map((v, i) => v + (i % 2 ? g.y : g.x)).join(' '))
        .join('')
      return '<path d="' + d + '"/>'
    })
    .join('')
}
export type Output = {
  ink?: string
  paper?: string
  width?: number
  padding?: number
  optimised?: boolean
}
export function dimensions(s: Scene, { width = 1600, padding = 0 }: Output = {}, raster = false) {
  requireThat(
    Number.isSafeInteger(width) &&
      width > 0 &&
      width <= 16000 &&
      Number.isFinite(padding) &&
      padding >= 0 &&
      padding <= 1,
    'INVALID_INPUT',
    'Width must be 1–16,000 px and padding 0–100%.',
  )
  const pad = Math.round(s.height * padding)
  const height = Math.ceil((width * (s.height + 2 * pad)) / (s.width + 2 * pad))
  requireThat(
    Number.isSafeInteger(height) &&
      height > 0 &&
      (!raster || (width * height <= limits.pixels && height <= 16000)),
    'LIMIT_EXCEEDED',
    'Choose a smaller width. PNGs are limited to 16 megapixels and 16,000 px per side.',
  )
  return { width, height, pad }
}
export function render(
  s: Scene,
  { ink = '#161616', paper, width = 1600, padding = 0, optimised = false }: Output = {},
) {
  requireThat(
    [ink, paper ?? '#ffffff'].every((color) => /^#[0-9a-f]{6}$/i.test(color)),
    'INVALID_INPUT',
    'Use six-digit hex colours.',
  )
  const { pad, height } = dimensions(s, { width, padding })
  // The integer output height can have a sub-pixel gutter. Extend paper
  // through the clipped edge so solid exports stay opaque at every pixel.
  const bleed = Math.ceil((s.width + 2 * pad) / width)
  const background = paper
    ? '<rect x="' +
      (s.left - pad) +
      '" y="' +
      (s.top - pad - bleed) +
      '" width="' +
      (s.width + 2 * pad) +
      '" height="' +
      (s.height + 2 * pad + 2 * bleed) +
      '" fill="' +
      paper +
      '"/>'
    : ''
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    width +
    '" height="' +
    height +
    '" viewBox="' +
    viewBox(s, pad) +
    '" role="img"><title>' +
    escapeXML(s.source) +
    '</title>' +
    background +
    '<g fill="' +
    ink +
    '" fill-rule="nonzero">' +
    (optimised ? flattened(s) : paths(s)) +
    '</g></svg>'
  )
}
export function proof(scenes: Scene[], numbers: number[], columns = 4) {
  const cell = 360,
    h = 200
  const content = scenes
    .map((s, i) => {
      const x = (i % columns) * cell,
        y = Math.floor(i / columns) * h
      return (
        '<g transform="translate(' +
        x +
        ' ' +
        y +
        ')"><rect width="360" height="200" fill="#ffffff" stroke="#dededc"/><text x="15" y="24" font-size="15" fill="#545452">' +
        String(numbers[i]).padStart(2, '0') +
        '</text><svg x="36" y="40" width="288" height="120" viewBox="' +
        viewBox(s) +
        '">' +
        paths(s).replaceAll('id="glyph-', 'id="c' + i + '-glyph-') +
        '</svg></g>'
      )
    })
    .join('')
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    columns * cell +
    '" height="' +
    Math.ceil(scenes.length / columns) * h +
    '" fill="#141414">' +
    content +
    '</svg>'
  )
}
