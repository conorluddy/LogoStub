import React, { useState } from 'react'
import { ArrowLeft, Minus, Plus, Undo2 } from 'lucide-react'
import type { Recipe, Scene } from '../../../packages/contracts/index.ts'
import { EM } from '../../../packages/contracts/index.ts'
import {
  aftersetSpacing,
  editAt,
  undo,
  nativeSpacing,
  boundaries,
  measureAt,
  spacingOptions,
} from '../../../packages/engine/refine.ts'
import { opportunities } from '../../../packages/geometry/lettering.ts'
import { ink } from '../../../packages/engine/compose.ts'
import { Mark, Modal } from './common.tsx'
import { resolveRecipes } from './jobs.ts'

type Option = { recipe: Recipe; scene: Scene; caption: string }
const em = (x: number | null) => (x === null ? '—' : (x / EM).toFixed(3))
export function ActualSizes({ scene, reverse }: { scene: Scene; reverse: boolean }) {
  return (
    <div className={'sizes ' + (reverse ? 'reverse' : '')}>
      {[180, 120, 84].map((w) => (
        <div key={w}>
          <div style={{ width: w, height: Math.min(160, (w * scene.height) / scene.width) }}>
            <Mark scene={scene} />
          </div>
          <small>{w} px</small>
        </div>
      ))}
    </div>
  )
}
export function Spacing({
  recipe,
  scene,
  update,
  close,
  ready,
}: {
  recipe: Recipe
  scene: Scene
  update: (r: Recipe) => void
  close: () => void
  ready: boolean
}) {
  const gaps = boundaries(scene)
  const [index, select] = useState(0)
  const gap = gaps.find((g) => g.boundary === index) ?? gaps[0]
  const [mode, setMode] = useState<'pair' | 'move'>('pair')
  const [delta, input] = useState('0.005')
  const [experimental, enable] = useState(false)
  const [options, show] = useState<Option[]>()
  const [loading, setLoading] = useState(false)
  const [message, warn] = useState('')
  const targets = opportunities(recipe, scene)
  const ft =
    targets.find((t) => t.boundary === gap?.boundary) ?? (targets.length === 1 ? targets[0] : undefined)
  const joined = recipe.edits.some((e) => e.op === 'joinFT')
  const stats = gap ? measureAt(scene, gap.boundary) : null
  const pair = gap ? [...gap.left, ...gap.right] : []
  function apply(d: number) {
    if (!ready || joined || !gap || !d) return
    try {
      update(editAt(recipe, scene, mode, gap.boundary, d))
      warn('')
    } catch (e) {
      warn((e as Error).message)
    }
  }
  async function previews(kind: 9 | 16 | 'ft') {
    try {
      setLoading(true)
      const list = kind === 'ft' ? [0, ...ft!.spans] : spacingOptions(kind)
      const result = await Promise.allSettled(
        list.map(async (n) => {
          const child =
            n === 0
              ? recipe
              : editAt(
                  recipe,
                  scene,
                  kind === 'ft' ? 'joinFT' : mode,
                  kind === 'ft' ? ft!.boundary : gap.boundary,
                  n,
                )
          const [s] = await resolveRecipes([child])
          const minimum = kind === 'ft' ? null : measureAt(s, gap.boundary).minimum
          const caption =
            (n === 0 ? 'Current' : em(n) + ' em') + (minimum === null ? '' : ' · Min ' + em(minimum))
          return { scene: s, recipe: child, caption }
        }),
      )
      show(result.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])))
      warn(result.some((r) => r.status === 'rejected') ? 'Unsafe proposals omitted.' : '')
    } catch (e) {
      warn((e as Error).message)
    } finally {
      setLoading(false)
    }
  }
  return (
    <div className="spacing">
      <button className="link" onClick={close}>
        <ArrowLeft /> Design settings
      </button>
      <h2>Optical spacing</h2>
      {gap && stats && (
        <>
          <div className="pairArt">
            <Mark scene={{ ...scene, glyphs: pair, ...ink(pair) }} />
          </div>
          <label>
            Boundary
            <select value={gap.boundary} onChange={(e) => select(+e.target.value)}>
              {gaps.map((g) => (
                <option key={g.boundary} value={g.boundary}>
                  {g.boundary} ·{' '}
                  {recipe.display === 'upper'
                    ? g.label.toUpperCase()
                    : recipe.display === 'lower'
                      ? g.label.toLowerCase()
                      : g.label}
                </option>
              ))}
            </select>
          </label>
          <div className="metrics">
            <p>
              Minimum gap {em(stats.minimum)} em
              <br />
              Median {em(stats.median)} · Next {em(stats.next)} em
            </p>
            {stats.minimum !== null && stats.minimum < 1000 && (
              <small>Close contours. Check the smallest proof.</small>
            )}
            {stats.uncertain && <small>Limited shared height. Check the contours.</small>}
          </div>
          <label>
            Operation
            <select value={mode} onChange={(e) => setMode(e.target.value as 'pair' | 'move')}>
              <option value="pair">Space pair and shift following</option>
              <option value="move">Move right cluster only</option>
            </select>
          </label>
          <div className="row nudges">
            <button
              className="border icon"
              title="Tighten by 0.005 em"
              aria-label="Tighten"
              onClick={() => apply(-500)}
              disabled={!ready || joined}
            >
              <Minus />
            </button>
            <input
              aria-label="Delta in em"
              type="number"
              disabled={!ready || joined}
              step={0.001}
              min={-0.15}
              max={0.15}
              value={delta}
              onChange={(e) => input(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') apply(Math.round(+delta * EM))
                if (['ArrowLeft', 'ArrowRight'].includes(e.key) && ready && !joined) {
                  e.preventDefault()
                  apply(e.key === 'ArrowRight' ? 500 : -500)
                }
              }}
            />
            <button
              className="border"
              disabled={!ready || joined || !+delta}
              onClick={() => apply(Math.round(+delta * EM))}
            >
              Apply
            </button>
            <button
              className="border icon"
              title="Widen by 0.005 em"
              aria-label="Widen"
              onClick={() => apply(500)}
              disabled={!ready || joined}
            >
              <Plus />
            </button>
          </div>
          {!joined && (
            <div className="row">
              {([9, 16] as const).map((n) => (
                <button
                  key={n}
                  className="border grow"
                  disabled={!ready || loading}
                  onClick={() => previews(n)}
                >
                  {n} options
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {ft && recipe.source.toUpperCase() === 'AFTERSET' && scene.glyphs.length === 8 && (
        <button
          className="border"
          disabled={!ready || recipe.edits.length >= 256}
          onClick={() => {
            update(aftersetSpacing(recipe, scene))
            select(2)
          }}
        >
          Use Afterset spacing
        </button>
      )}
      {!ft && targets.length > 1 && <small>Choose the FT boundary to edit.</small>}
      {!gap && !joined && <small>This design has no adjustable boundaries.</small>}
      {ft && !joined && (
        <label className="check">
          <input type="checkbox" checked={experimental} onChange={(e) => enable(e.target.checked)} />{' '}
          Experimental FT lettering
        </label>
      )}
      {experimental && ft && !joined && (
        <div className="row">
          <button className="border grow" disabled={!ready || loading} onClick={() => previews('ft')}>
            Join FT…
          </button>
          <button
            className="border grow"
            disabled={!ready}
            onClick={() => {
              try {
                update(editAt(recipe, scene, 'trimF', ft.boundary, 3000))
              } catch (e) {
                warn((e as Error).message)
              }
            }}
          >
            Trim F
          </button>
        </div>
      )}
      {joined && <p>FT is one outline. Undo the join to edit its spacing.</p>}
      <div className="row">
        <button className="link" disabled={!recipe.edits.length} onClick={() => update(undo(recipe))}>
          <Undo2 />
          Undo
        </button>
        <span className="spacer" />
        <button className="link" onClick={() => update(nativeSpacing(recipe))}>
          Restore native
        </button>
      </div>
      {message && <p>{message}</p>}
      {options && (
        <Modal wide title="Choose a proof" close={() => show(undefined)}>
          <div className="compareGrid proofs">
            {options.map((o) => (
              <button
                key={o.recipe.id}
                onClick={() => {
                  update(o.recipe)
                  show(undefined)
                }}
              >
                <Mark scene={o.scene} />
                <small>
                  {o.caption} · Δ width {em(o.scene.width - scene.width)} em
                </small>
              </button>
            ))}
          </div>
          {message && <p>{message}</p>}
        </Modal>
      )}
    </div>
  )
}
