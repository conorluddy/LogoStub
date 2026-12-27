import { limits, requireThat } from '../contracts/index.ts'
import type { Scene } from '../contracts/index.ts'
import { paths, viewBox } from './index.ts'

export function comparison(scenes: Scene[], widths = [180, 120, 84], equalHeight = false) {
  requireThat(
    scenes.length &&
      scenes.length <= 8 &&
      widths.length &&
      widths.length <= 4 &&
      widths.every((w) => Number.isSafeInteger(w) && w >= 32 && w <= 480),
    'LIMIT_EXCEEDED',
    'Choose up to eight designs and four widths between 32 and 480 px.',
  )
  const maxAspect = Math.max(...scenes.map((s) => s.width / s.height))
  const ratio = (s: Scene) => (equalHeight ? maxAspect : s.width / s.height)
  const columnWidth = widths.reduce((sum, w) => sum + w + 32, 36)
  const heights = scenes.map((s) => Math.ceil(Math.max(...widths) / ratio(s)) + 44)
  const width = columnWidth * 2,
    height = heights.reduce((n, h) => n + h, 0)
  requireThat(
    width * height <= limits.pixels && height <= 16000,
    'LIMIT_EXCEEDED',
    'Choose fewer designs or smaller sizes.',
  )
  let body = ''
  for (const side of [0, 1]) {
    const ink = side ? '#ffffff' : '#141415',
      paper = side ? '#141415' : '#ffffff'
    let y = 0
    body +=
      '<rect x="' +
      side * columnWidth +
      '" width="' +
      columnWidth +
      '" height="' +
      height +
      '" fill="' +
      paper +
      '"/><g fill="' +
      ink +
      '">'
    for (const [i, s] of scenes.entries()) {
      let x = side * columnWidth
      const middle = y + heights[i] / 2
      body +=
        '<text x="' +
        (x + 10) +
        '" y="' +
        (middle + 4) +
        '" font-size="12">' +
        String(i + 1).padStart(2, '0') +
        '</text>'
      x += 36
      for (const [j, w] of widths.entries()) {
        const h = w / ratio(s),
          actual = (h * s.width) / s.height
        body +=
          '<svg x="' +
          (x + 16 + (w - actual) / 2) +
          '" y="' +
          (middle - h / 2) +
          '" width="' +
          actual +
          '" height="' +
          h +
          '" viewBox="' +
          viewBox(s) +
          '">' +
          paths(s).replaceAll('id="glyph-', 'id="p' + side + '-' + i + '-' + j + '-') +
          '</svg>'
        x += w + 32
      }
      y += heights[i]
    }
    body += '</g>'
  }
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    width +
    '" height="' +
    height +
    '">' +
    body +
    '</svg>'
  )
}
