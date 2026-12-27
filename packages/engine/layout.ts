import { EM, requireThat } from '../contracts/index.ts'
import type { Glyph, Recipe } from '../contracts/index.ts'
import { transform, measure, pairs } from '../geometry/contours.ts'

export function adjustLines(lines: Glyph[][], recipe: Recipe) {
  const t = recipe.treatment
  if (t === 'grid') {
    const side = Math.sqrt(recipe.runs.length)
    requireThat(
      lines.length === side && lines.every((line) => line.length === side),
      'INVALID_GEOMETRY',
      'Use one glyph per grid position.',
    )
    const cell = Math.max(...lines.flat().map((g) => g.right - g.left), EM * 0.8) + recipe.tracking
    for (const line of lines)
      for (const [i, g] of line.entries()) g.x = Math.round(i * cell - (g.left + g.right) / 2)
  }
  if (t === 'fit') {
    const widths = lines.map((line) => {
      const visible = line.filter((g) => g.path)
      return (
        Math.max(...visible.map((g) => g.x + g.right)) - Math.min(...visible.map((g) => g.x + g.left))
      )
    })
    const target = Math.max(...widths)
    for (const [i, line] of lines.entries()) {
      const scale = target / widths[i]
      requireThat(
        scale <= 2.5,
        'INVALID_GEOMETRY',
        'These groups differ too much in width. Try equal-size stacking.',
      )
      if (scale === 1) continue
      for (const g of line) {
        transform(g, (x, y) => [x * scale, y * scale])
        g.x = Math.round(g.x * scale)
        g.y = Math.round(g.y * scale)
        g.advance = Math.round(g.advance * scale)
      }
    }
  }
  if (t === 'inclined') {
    // Fixed matrix for a six-degree rotation of the complete baseline.
    const turn = (x: number, y: number): [number, number] => [
      Math.round(0.994521895 * x + 0.104528463 * y),
      Math.round(-0.104528463 * x + 0.994521895 * y),
    ]
    for (const g of lines[0]) {
      transform(g, turn)
      const [x, y] = turn(g.x, g.y)
      g.x = x
      g.y = y
    }
  }
  if (t === 'tight' || recipe.tracking < 0 || recipe.edits.length) {
    for (const line of lines) {
      for (const { left, right } of pairs(line)) {
        const gap =
          Math.min(...right.map((g) => g.x + g.left)) - Math.max(...left.map((g) => g.x + g.right))
        if (gap >= 0) continue
        const clearance = measure(left, right).minimum
        if (clearance === null || clearance >= 0) continue
        if (t === 'tight' && !recipe.edits.length) {
          const amount = 500 - clearance
          for (const g of line) if (g.cluster >= right[0].cluster) g.x += amount
        } else
          requireThat(false, 'INVALID_GEOMETRY', 'These outlines may collide. Increase the spacing.')
      }
    }
  }
}
