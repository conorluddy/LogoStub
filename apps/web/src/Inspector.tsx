import { Spacing, ActualSizes } from './Spacing.tsx'
import React, { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react'
import type { Recipe, Scene, Sheet, Treatment } from '../../../packages/contracts/index.ts'
import { faces, lookup } from '../../../packages/catalogue/index.ts'
import { ineligible } from '../../../packages/engine/registry.ts'
import { evaluate } from '../../../packages/engine/ranking.ts'
import { compose, labels, revise } from '../../../packages/engine/compose.ts'
import { DownloadBar } from './Exports.tsx'
import { Mark, Modal, Fav } from './common.tsx'
import { resolveRecipes } from './jobs.ts'

type Props = {
  original: Recipe
  scene: Scene
  sheet?: Sheet
  title: string
  close: () => void
  previous: () => void
  next: () => void
  star: boolean
  toggle: () => void
  save: (recipe: Recipe, scene: Scene) => void
  dark: boolean
}
export function Inspector({
  original,
  scene,
  sheet,
  title,
  close,
  previous,
  next,
  star,
  toggle,
  save,
  dark,
}: Props) {
  const [recipe, set] = useState(original)
  const [refining, refine] = useState(false)
  const locked = recipe.edits.length > 0
  const [proof, setProof] = useState(scene)
  const [error, setError] = useState('')
  const [reverse, setReverse] = useState(dark)
  const [compare, setCompare] = useState(false)
  const changed = recipe.id !== original.id
  const ready = recipe.id === proof.recipeId
  const face = lookup(recipe.runs[0].asset)
  const breaks = sheet?.brief.boundaries ?? original.runs.slice(1).map((r) => r.start)
  useEffect(() => {
    let stale = false
    setError('')
    if (!changed) {
      setProof(scene)
      return
    }
    resolveRecipes([recipe])
      .then(([s]) => {
        if (!stale) setProof(s)
      })
      .catch((e) => {
        if (!stale) setError(e.message)
      })
    return () => {
      stale = true
    }
  }, [recipe, scene])
  function change(asset: string, treatment: Treatment) {
    try {
      set(
        compose({
          asset,
          source: original.source,
          treatment,
          boundaries: breaks,
          display: recipe.display,
          tracking: treatment === recipe.treatment ? recipe.tracking : undefined,
          align: recipe.align,
        }),
      )
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const metrics = sheet && ready ? evaluate(recipe, proof, sheet.brief) : undefined
  return (
    <Modal
      title={title}
      close={close}
      wide
      actions={
        <>
          <button className="icon" aria-label="Previous design" onClick={previous}>
            <ChevronLeft />
          </button>
          <button className="icon" aria-label="Next design" onClick={next}>
            <ChevronRight />
          </button>
          <Fav active={star} label={title} toggle={toggle} />
        </>
      }
    >
      <div className="inspector">
        <div className="stageWrap">
          <div className={'stage ' + (reverse ? 'reverse' : '')}>
            {compare && changed && (
              <div className="art">
                <Mark scene={scene} />
                <small>Original</small>
              </div>
            )}
            <div className="art">
              <Mark scene={proof} />
              {compare && changed && <small>Variant</small>}
            </div>
          </div>
          {refining && <ActualSizes scene={proof} reverse={reverse} />}
          <div className="row stageControls">
            <button aria-pressed={reverse} onClick={() => setReverse(!reverse)} className="border">
              Reverse
            </button>
            {changed && (
              <button aria-pressed={compare} className="border" onClick={() => setCompare(!compare)}>
                Compare
              </button>
            )}
            <span className="spacer" />
            <span className="mono">{sheet ? 'Seed ' + sheet.brief.seed : 'Saved variant'}</span>
          </div>
        </div>
        <aside>
          {refining ? (
            <Spacing
              recipe={recipe}
              scene={proof}
              update={set}
              ready={ready}
              close={() => refine(false)}
            />
          ) : (
            <>
              <label>
                Typeface
                <select
                  disabled={locked}
                  value={face.id}
                  onChange={(e) => change(e.target.value, recipe.treatment)}
                >
                  {faces.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.family} {f.axes.wght ? 'Variable' : f.style}
                    </option>
                  ))}
                </select>
              </label>
              {face.axes.wght && (
                <label>
                  Weight <output>{recipe.runs[0].weight}</output>
                  <input
                    type="range"
                    disabled={locked}
                    min={300}
                    max={700}
                    value={recipe.runs[0].weight}
                    onChange={(e) =>
                      set(
                        revise(recipe, {
                          runs: recipe.runs.map((r) =>
                            r.asset === face.id ? { ...r, weight: +e.target.value } : r,
                          ),
                        }),
                      )
                    }
                  />
                </label>
              )}
              <label>
                Layout
                <select
                  disabled={locked}
                  value={recipe.treatment}
                  onChange={(e) => change(face.id, e.target.value as Treatment)}
                >
                  {(Object.keys(labels) as Treatment[]).map((t) => (
                    <option
                      key={t}
                      value={t}
                      title={ineligible(t, original.source, face.id, breaks)}
                      disabled={!!ineligible(t, original.source, face.id, breaks)}
                    >
                      {labels[t]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Letter case
                <select
                  disabled={locked || recipe.treatment === 'capitals'}
                  value={recipe.display}
                  onChange={(e) =>
                    set(revise(recipe, { display: e.target.value as Recipe['display'] }))
                  }
                >
                  <option value="original">As entered</option>
                  <option value="upper">UPPERCASE</option>
                  <option value="lower">lowercase</option>
                </select>
              </label>
              <label>
                Tracking <output>{(recipe.tracking / 100000).toFixed(3)} em</output>
                <input
                  type="range"
                  disabled={recipe.edits.some((e) => e.op === 'joinFT')}
                  min={-9000}
                  max={40000}
                  step={500}
                  value={recipe.tracking}
                  onChange={(e) => set(revise(recipe, { tracking: +e.target.value }))}
                />
              </label>
              {!['grid', 'fit', 'inclined', 'tight'].includes(recipe.treatment) && (
                <button className="border" onClick={() => refine(true)}>
                  Adjust spacing
                </button>
              )}
              {locked && <small>Restore native spacing to change typeface or layout.</small>}
              {metrics && (
                <details className="metrics">
                  <summary>Design details</summary>
                  <p>{recipe.runs.map((r) => lookup(r.asset).family + ' ' + r.weight).join(' / ')}</p>
                  <p>
                    {(proof.width / 100000).toFixed(3)} × {(proof.height / 100000).toFixed(3)} em
                  </p>
                  <p>
                    Fit {metrics.fit}% · Balance {metrics.balance}%<br />
                    Legibility {metrics.legibility}% · Layout {metrics.suitability}%
                  </p>
                  <small>Estimates before seed and diversity adjustments.</small>
                </details>
              )}
            </>
          )}
          {error && <p role="alert">{error}</p>}
          {changed && (
            <div className="row">
              <button
                title="Reset"
                aria-label="Reset"
                className="icon border"
                onClick={() => {
                  set(original)
                  setError('')
                }}
              >
                <RotateCcw />
              </button>
              <button
                className="border grow"
                disabled={!ready}
                onClick={() => {
                  try {
                    save(recipe, proof)
                  } catch (e) {
                    setError(e instanceof Error ? e.message : 'Could not save variant.')
                  }
                }}
              >
                Save variant
              </button>
            </div>
          )}
          <DownloadBar scene={proof} recipe={recipe} reverse={reverse} disabled={!ready} />
        </aside>
      </div>
    </Modal>
  )
}
