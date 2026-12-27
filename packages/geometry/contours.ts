import type { Glyph } from '../contracts/index.ts'

type Point = [number, number]
type Segment = [Point, Point]
export function commands(path: string) {
  return (path.match(/[MLQCZ][^MLQCZ]*/g) ?? []).map((c) => ({
    op: c[0],
    args: c.length === 1 ? [] : c.slice(1).trim().split(' ').map(Number),
  }))
}
export function transform(g: Glyph, map: (x: number, y: number) => Point) {
  const xs: number[] = [],
    ys: number[] = []
  g.path = commands(g.path)
    .map(({ op, args }) => {
      const result: number[] = []
      for (let i = 0; i < args.length; i += 2) {
        const [x, y] = map(args[i], args[i + 1]).map(Math.round)
        xs.push(x)
        ys.push(y)
        result.push(x, y)
      }
      return op + result.join(' ')
    })
    .join('')
  if (!xs.length) return
  // Include all transformed control points for conservative export bounds.
  g.left = Math.min(...xs)
  g.right = Math.max(...xs)
  g.top = Math.min(...ys)
  g.bottom = Math.max(...ys)
}
function segments(g: Glyph) {
  const lines: Segment[] = []
  let last: Point = [0, 0],
    first: Point = last
  function line(point: Point) {
    lines.push([last, point])
    last = point
  }
  for (const { op, args } of commands(g.path)) {
    const [x, y] = last
    if (op === 'M') last = first = [args[0] + g.x, args[1] + g.y]
    else if (op === 'Z') line(first)
    else if (op === 'L') line([args[0] + g.x, args[1] + g.y])
    else {
      const a = args.map((v, i) => v + (i % 2 ? g.y : g.x))
      for (let i = 1; i <= 16; i++) {
        const t = i / 16,
          u = 1 - t
        const at = (p: number, j: number) =>
          op === 'Q'
            ? u * u * p + 2 * u * t * a[j] + t * t * a[j + 2]
            : u ** 3 * p + 3 * u * u * t * a[j] + 3 * u * t * t * a[j + 2] + t ** 3 * a[j + 4]
        line([at(x, 0), at(y, 1)])
      }
    }
  }
  return lines
}
function extremes(lines: Segment[], height: number) {
  let min = Infinity,
    max = -Infinity
  for (const [[x1, y1], [x2, y2]] of lines) {
    if (height < Math.min(y1, y2) || height >= Math.max(y1, y2)) continue
    const x = x1 + ((x2 - x1) * (height - y1)) / (y2 - y1)
    min = Math.min(min, x)
    max = Math.max(max, x)
  }
  return { min, max }
}
export function measure(left: Glyph[], right: Glyph[], steps = 80) {
  const a = left.flatMap(segments),
    b = right.flatMap(segments)
  const top = Math.max(...[left, right].map((arr) => Math.min(...arr.map((g) => g.top + g.y))))
  const bottom = Math.min(...[left, right].map((arr) => Math.max(...arr.map((g) => g.bottom + g.y))))
  const gaps: number[] = []
  if (bottom > top)
    for (let i = 0; i < steps; i++) {
      const y = top + ((bottom - top) * (i + 0.5)) / steps
      const gap = extremes(b, y).min - extremes(a, y).max
      if (Number.isFinite(gap)) gaps.push(Math.round(gap))
    }
  gaps.sort((a, b) => a - b)
  const total = gaps.reduce((a, b) => a + b, 0)
  return {
    minimum: gaps[0] ?? null,
    median: gaps[Math.floor(gaps.length / 2)] ?? null,
    lowerQuartile: gaps[Math.floor(gaps.length / 4)] ?? null,
    upperQuartile: gaps[Math.floor((gaps.length * 3) / 4)] ?? null,
    area: Math.round((total * (bottom - top)) / steps),
    samples: gaps.length,
    overlap: gaps.some((g) => g < 0),
    uncertain: gaps.length < steps / 4,
  }
}
export function pairs(glyphs: Glyph[]) {
  const groups: Glyph[][] = []
  for (const g of glyphs) {
    if (groups.at(-1)?.[0].cluster === g.cluster) groups.at(-1)!.push(g)
    else groups.push([g])
  }
  return groups.slice(1).flatMap((right, i) => {
    const left = groups[i]
    if (left[0].line !== right[0].line || !left.some((g) => g.path) || !right.some((g) => g.path))
      return []
    return [{ left, right, boundary: right[0].cluster }]
  })
}

// Small fixed monochrome mask for relative visual similarity, independent of platform rasterisation.
export function mask(scene: import('../contracts/index.ts').Scene) {
  const rows = new Uint32Array(16)
  for (const glyph of scene.glyphs) {
    if (!glyph.path) continue
    const lines = segments(glyph)
    for (let i = 0; i < rows.length; i++) {
      const height = scene.top + (scene.height * (i + 0.5)) / rows.length
      if (height < glyph.top + glyph.y || height > glyph.bottom + glyph.y) continue
      const crosses: number[] = []
      for (const [[x1, y1], [x2, y2]] of lines) {
        if (y1 > height === y2 > height) continue
        crosses.push(x1 + ((height - y1) * (x2 - x1)) / (y2 - y1))
      }
      crosses.sort((a, b) => a - b)
      for (let j = 1; j < crosses.length; j += 2) {
        const from = Math.max(0, Math.ceil(((crosses[j - 1] - scene.left) * 32) / scene.width - 0.5))
        const to = Math.min(32, Math.ceil(((crosses[j] - scene.left) * 32) / scene.width - 0.5))
        for (let k = from; k < to; k++) rows[i] |= 1 << k
      }
    }
  }
  return rows
}
