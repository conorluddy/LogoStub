import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { nodeShape } from '../apps/cli/runtime.ts'
import { revise } from '../packages/engine/compose.ts'
import { evolve, allocate } from '../packages/engine/evolve.ts'
import { learn, recordFeedback } from '../packages/engine/feedback.ts'
import { openProject, appendSheet, favourite, addVariant, sheetId } from '../packages/engine/project.ts'
import type { Evolution, Feedback } from '../packages/contracts/index.ts'
const p = openProject(JSON.parse(readFileSync('fixtures/proofs/project.json', 'utf8')))
const ids = p.recipes.map((r) => r.id)
const votes: Feedback = {
  sheetId: p.sheets[0].id,
  actor: 'human',
  selected: [ids[7], ids[1]],
  rejected: [ids[0]],
  viewed: ids,
  reset: false,
}
const request: Evolution = { votes, locks: [], count: 64, seed: 42 }
const ctx = { shape: nodeShape }
test('bounded evolution, deterministic quotas and independent branches', async () => {
  const a = await evolve(p, request, ctx)
  const b = await evolve(favourite(p, ids[0]), request, ctx)
  assert.deepEqual(a.sheet, b.sheet)
  const strategies = ['mutation', 'crossover', 'neighbour', 'layout', 'wildcard']
  assert.deepEqual(
    strategies.map((s) => a.sheet.round!.lineage.filter((t) => t.strategy === s).length),
    [22, 16, 13, 7, 6],
  )
  const next = appendSheet(p, a.sheet, a.recipes)
  const alt = await evolve(next, { ...request, seed: 128 }, ctx)
  const reopened = openProject(appendSheet(next, alt.sheet, alt.recipes))
  assert.equal(reopened.sheets.length, 3)
  assert.deepEqual(reopened.sheets[0], p.sheets[0])
  for (let i = 1; i <= 100; i++) {
    const seats = allocate(i, [true, false, true, true, true])
    assert.equal(
      seats.reduce((a, b) => a + b),
      i,
    )
    assert.equal(seats[1], 0)
  }
})
test('one parent, locks, conflicting votes and isolated actor state', async () => {
  const single = { ...votes, selected: [ids[7]] }
  const locked = await evolve(
    p,
    { ...request, votes: single, locks: [{ field: 'face', reference: ids[7] }] },
    ctx,
  )
  assert.ok(locked.recipes.every((r) => r.runs.every((run) => run.asset === 'space-bold')))
  assert.ok(!locked.sheet.round!.lineage.some((r) => r.strategy === 'crossover'))
  assert.throws(() => recordFeedback(p, { ...votes, rejected: votes.selected }))
  const both = recordFeedback(recordFeedback(p, votes), { ...single, actor: 'agent' })
  assert.equal(both.feedback!.length, 2)
  await assert.rejects(
    evolve(
      p,
      {
        ...request,
        locks: [
          { field: 'face', reference: ids[7] },
          { field: 'family', reference: ids[1] },
        ],
      },
      ctx,
    ),
    { code: 'LOCK_CONFLICT' },
  )
})
test('exposure correction discounts prevalent uppercase', () => {
  const keys = Array.from({ length: 64 }, (_, i) => 'item' + i)
  function score(amount: number) {
    const pool = new Map(
      keys.map((id, i) => [
        id,
        { ...p.recipes[0], display: i < amount ? ('upper' as const) : ('original' as const) },
      ]),
    )
    return learn(
      p.sheets[0],
      { ...votes, selected: keys.slice(0, 4), viewed: keys, rejected: [] },
      pool,
    )[0]
  }
  assert.ok(score(60) < score(16))
})

test('variant history must be reachable and acyclic, including after reverting an edit', () => {
  const parent = p.recipes[0]
  const first = revise(parent, { tracking: 1111 })
  const second = revise(parent, { tracking: 2222 })
  const edited = addVariant(addVariant(p, parent.id, first), first.id, second)
  const restored = addVariant(edited, second.id, parent)
  assert.deepEqual(restored.variants, edited.variants)
  assert.equal(openProject(restored).recipes.length, p.recipes.length + 2)
  const merged = addVariant(edited, ids[1], second)
  assert.equal(openProject(merged).variants.length, 3)
  for (const link of [
    { parent: second.id, child: parent.id },
    { parent: second.id, child: second.id },
    { parent: first.id, child: second.id },
    { parent: parent.id, child: '0'.repeat(64) },
  ])
    assert.throws(() => openProject({ ...edited, variants: [...edited.variants, link] }), {
      code: 'INVALID_INPUT',
    })
  assert.throws(() => openProject({ ...edited, variants: [] }), /Unreachable/)
  assert.throws(() => openProject({ ...p, feedback: [votes, votes] }), /Duplicate feedback/)
  assert.throws(() => openProject({ ...p, favourites: [ids[0], ids[0]] }), /duplicate favourite/)
})

test('rehashed history cannot forge learned weights or duplicate parent votes', async () => {
  const g = await evolve(p, { ...request, count: 8 }, ctx)
  for (const bad of ['weights', 'parents']) {
    const sheet = structuredClone(g.sheet)
    if (bad === 'weights') sheet.round!.weights[0]++
    else sheet.round!.lineage[0].parents = [ids[7], ids[7]]
    sheet.id = sheetId(sheet)
    assert.throws(() => openProject(appendSheet(p, sheet, g.recipes)), { code: 'INVALID_INPUT' })
  }
})

test('replay guard rejects compact files that would expand past the project budget', () => {
  const long = { ...p.recipes[0], source: 'A'.repeat(128) }
  assert.throws(() => openProject({ ...p, recipes: Array.from({ length: 1001 }, () => long) }), {
    code: 'LIMIT_EXCEEDED',
  })
})
