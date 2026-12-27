import { Feedback, requireThat, hash } from '../contracts/index.ts'
import type { Lock, Project, Recipe, Sheet } from '../contracts/index.ts'
import { lookup } from '../catalogue/index.ts'

export function validateVotes(p: Project, data: Feedback) {
  const votes = Feedback.parse(data)
  const sheet = p.sheets.find((s) => s.id === votes.sheetId)
  requireThat(sheet, 'NOT_FOUND', 'Select an existing sheet.')
  const ids = new Set(sheet.rows.map((row) => row.recipeId))
  const distinct = [...votes.selected, ...votes.rejected]
  requireThat(
    new Set(distinct).size === distinct.length && new Set(votes.viewed).size === votes.viewed.length,
    'INVALID_INPUT',
    'Each design can receive only one vote.',
  )
  requireThat(
    votes.viewed.every((id) => ids.has(id)) && distinct.every((id) => votes.viewed.includes(id)),
    'INVALID_INPUT',
    'Only reviewed designs from this sheet can receive votes.',
  )
  return sheet
}
export function recordFeedback(p: Project, votes: Feedback): Project {
  validateVotes(p, votes)
  const previous = (p.feedback ?? []).filter(
    (f) => f.sheetId !== votes.sheetId || f.actor !== votes.actor,
  )
  return { ...p, revision: p.revision + 1, feedback: [...previous, votes] }
}
export function traits(r: Recipe) {
  return [
    Number(r.display === 'upper'),
    r.runs[0].weight / 1000,
    Number(lookup(r.runs[0].asset).italic),
    Number(r.runs.length > 1),
    (r.tracking + 9000) / 49000,
  ]
}
export function learn(sheet: Sheet, votes: Feedback, recipes: Map<string, Recipe>) {
  const prev =
    !votes.reset && sheet.round?.votes.actor === votes.actor ? sheet.round.weights : [0, 0, 0, 0, 0]
  const n = votes.selected.length + votes.rejected.length
  const mean = (list: string[], index: number) =>
    list.reduce((v, id) => v + traits(recipes.get(id)!)[index], 0) / list.length
  return prev.map((v, i) => {
    if (!n || !votes.viewed.length) return v
    const baseline = mean(votes.viewed, i)
    const pos = votes.selected.length ? mean(votes.selected, i) - baseline : 0
    const neg = votes.rejected.length ? mean(votes.rejected, i) - baseline : 0
    return Math.max(-10000, Math.min(10000, Math.round(v + (2500 * (pos - 0.5 * neg) * n) / (n + 5))))
  })
}
export function lockedValue(r: Recipe, field: Lock['field']) {
  switch (field) {
    case 'family':
      return [...new Set(r.runs.map((run) => lookup(run.asset).family))]
    case 'face':
      return [
        ...new Set(
          r.runs.map((run) => run.digest + ':' + run.weight + ':' + run.kern + ':' + run.liga),
        ),
      ]
    case 'case':
      return r.display
    case 'layout':
      return r.treatment
    case 'alignment':
      return r.align
    case 'segmentation':
      return r.runs.map((run) => run.end)
    case 'spacing':
      return [r.tracking, r.edits]
  }
}
export function verifyLocks(
  child: Recipe,
  locks: Lock[],
  recipes: Map<string, Recipe>,
  selected: string[],
) {
  return locks.every((lock) => {
    const reference = recipes.get(lock.reference)
    return (
      reference &&
      selected.includes(reference.id) &&
      hash(lockedValue(child, lock.field)) === hash(lockedValue(reference, lock.field))
    )
  })
}
