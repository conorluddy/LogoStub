import type { HarfBuzz } from 'harfbuzzjs'
import { EM, requireThat, split } from '../contracts/index.ts'
import type { Glyph } from '../contracts/index.ts'
import { lookup, verified } from '../catalogue/index.ts'
import type { Resolver } from '../catalogue/index.ts'
export interface ShapeInput {
  text: string
  asset: string
  weight?: number
  kern?: boolean
  liga?: boolean
  display?: 'upper' | 'lower' | 'original'
  scale?: number
  start?: number
  line?: number
}
export function createShaper(hb: HarfBuzz, load: Resolver) {
  const resolve = verified(load)
  return async function shape({
    text,
    asset,
    weight,
    kern = true,
    liga = true,
    display = 'original',
    scale = EM,
    start = 0,
    line = 0,
  }: ShapeInput): Promise<Glyph[]> {
    const face = lookup(asset)
    const bytes = await resolve(face)
    const blob = hb.createBlob(bytes)
    const fontFace = hb.createFace(blob, 0)
    const font = hb.createFont(fontFace)
    const buffer = hb.createBuffer()
    try {
      const w = weight ?? face.weight
      const axis = face.axes.wght
      requireThat(
        axis ? w >= axis[0] && w <= axis[2] : w === face.weight,
        'LOCK_CONFLICT',
        'Weight unavailable on this face.',
        'weight',
      )
      if (axis) font.setVariations({ wght: w })
      const chars = split(text)
      const source: number[] = []
      const mapped = chars
        .map((g, i) => {
          const part = display === 'upper' ? g.toUpperCase() : display === 'lower' ? g.toLowerCase() : g
          for (let n = 0; n < part.length; n++) source.push(start + i)
          return part
        })
        .join('')
      buffer.addText(mapped)
      buffer.setScript('Latn')
      buffer.setLanguage('en')
      buffer.setDirection('ltr')
      hb.shape(font, buffer, 'kern=' + Number(kern) + ',liga=' + Number(liga))
      const ticks = (x: number) => Math.round((x * scale) / fontFace.upem) || 0
      const rows = buffer.json()
      const result: Glyph[] = []
      let end = start + chars.length
      for (let i = rows.length - 1; i >= 0; i--) {
        const { g, cl, dx, dy, ax } = rows[i]
        const cluster = source[cl]
        requireThat(
          g !== 0,
          'UNSUPPORTED_TEXT',
          face.family + ' is missing a glyph at position ' + (cluster + 1) + '.',
          'name',
        )
        if (i < rows.length - 1 && source[rows[i + 1].cl] !== cluster) end = source[rows[i + 1].cl]
        const ext = font.glyphExtents(g)
        const path = font
          .glyphToJson(g)
          .map((c) => c.type + c.values.map((n, j) => ticks(j % 2 ? -n : n)).join(' '))
          .join('')
        requireThat(
          !path || (path.endsWith('Z') && !path.includes('NaN')),
          'INVALID_GEOMETRY',
          'Invalid glyph outline.',
        )
        result.push({
          gid: g,
          cluster,
          end,
          line,
          path,
          x: 0,
          y: 0,
          dx: ticks(dx),
          dy: ticks(-dy),
          advance: ticks(ax),
          left: ext ? ticks(ext.xBearing) : 0,
          right: ext ? ticks(ext.xBearing + ext.width) : 0,
          top: ext ? ticks(-ext.yBearing) : 0,
          bottom: ext ? ticks(-ext.yBearing - ext.height) : 0,
        })
      }
      return result.reverse()
    } finally {
      buffer.destroy()
      font.destroy()
      fontFace.destroy()
      blob.destroy()
    }
  }
}
export type Shaper = ReturnType<typeof createShaper>
