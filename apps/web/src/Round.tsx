import React, { useEffect, useRef, useState } from 'react'
import type { Feedback, Scene, Sheet, Lock, Evolution } from '../../../packages/contracts/index.ts'
import { Mark, Modal, number } from './common.tsx'
import { randomSeed } from './Settings.tsx'
const locks: Record<Lock['field'], string> = {
  family: 'Family',
  face: 'Exact face',
  case: 'Letter case',
  layout: 'Layout',
  segmentation: 'Breaks',
  alignment: 'Alignment',
  spacing: 'Spacing',
}
export function useExposure(sheet?: Sheet) {
  const views = useRef(new Set<string>())
  useEffect(() => {
    views.current = new Set()
    const pending = new Map<Element, number>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const target = e.target as HTMLElement
          clearTimeout(pending.get(target))
          if (e.intersectionRatio >= 0.5 && document.visibilityState === 'visible') {
            pending.set(
              target,
              window.setTimeout(() => {
                if (document.visibilityState === 'visible') views.current.add(target.dataset.recipe!)
              }, 500),
            )
          }
        }
      },
      { threshold: 0.5 },
    )
    document.querySelectorAll('[data-recipe]').forEach((tile) => observer.observe(tile))
    return () => {
      observer.disconnect()
      pending.forEach((timer) => clearTimeout(timer))
    }
  }, [sheet?.id])
  return views
}
export function Round({
  sheet,
  votes,
  scenes,
  close,
  run,
}: {
  sheet: Sheet
  votes: Feedback
  scenes: Record<string, Scene>
  close: () => void
  run: (request: Evolution) => void
}) {
  const [chosen, set] = useState<Lock[]>([])
  const [count, size] = useState(sheet.brief.count)
  const [reset, clear] = useState(false)
  const label = (id: string) => number(sheet.rows.findIndex((r) => r.recipeId === id) + 1)
  return (
    <Modal title="Evolve selection" close={close}>
      <div className="settings">
        <div className="miniGrid">
          {votes.selected.map((id) => (
            <div key={id}>
              <small>{label(id)}</small>
              <Mark scene={scenes[id]} />
            </div>
          ))}
        </div>
        <p>
          Lock each setting to a parent, or leave it free to vary. The original sheet stays in history.
        </p>
        <div className="lockGrid">
          {Object.entries(locks).map(([field, text]) => (
            <label key={field}>
              {text}
              <select
                value={chosen.find((l) => l.field === field)?.reference ?? ''}
                onChange={(e) => {
                  const others = chosen.filter((l) => l.field !== field)
                  set(
                    !e.target.value
                      ? others
                      : [...others, { field: field as Lock['field'], reference: e.target.value }],
                  )
                }}
              >
                <option value="">Free</option>
                {votes.selected.map((id) => (
                  <option key={id} value={id}>
                    Keep {label(id)}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label>
            Sheet size
            <select value={count} onChange={(e) => size(+e.target.value)}>
              {Array.from(new Set([16, 36, 64, 100, count])).map((n) => (
                <option key={n} value={n}>
                  {n} designs
                </option>
              ))}
            </select>
          </label>
        </div>
        {sheet.round && (
          <label className="check">
            <input type="checkbox" checked={reset} onChange={(e) => clear(e.target.checked)} /> Reset
            preferences for this branch
          </label>
        )}
        <button
          className="primary"
          onClick={() => run({ votes: { ...votes, reset }, seed: randomSeed(), locks: chosen, count })}
        >
          Create next round
        </button>
      </div>
    </Modal>
  )
}
