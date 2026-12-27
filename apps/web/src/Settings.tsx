import React, { useState } from 'react'
import type { Brief } from '../../../packages/contracts/index.ts'
import { split } from '../../../packages/contracts/index.ts'
import { suggestions } from '../../../packages/engine/analyse.ts'
import { Modal } from './common.tsx'
import { labels } from '../../../packages/engine/registry.ts'
import { faces } from '../../../packages/catalogue/index.ts'
import { searchFonts } from '../../../packages/catalogue/search.ts'
import { Dices } from 'lucide-react'

export const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]
export function Settings({
  brief,
  close,
  apply,
}: {
  brief: Brief
  close: () => void
  apply: (b: Brief) => void
}) {
  const [draft, set] = useState(brief)
  const [query, search] = useState('')
  const [page, setPage] = useState(0)
  const matches = searchFonts(query, page, 8, false, draft.name)
  const chars = split(draft.name)
  const hint = suggestions(draft.name)
  function toggle(n: number) {
    set({
      ...draft,
      boundaries: draft.boundaries.includes(n)
        ? draft.boundaries.filter((v) => v !== n)
        : [...draft.boundaries, n].sort((a, b) => a - b),
    })
  }
  return (
    <Modal title="Generation settings" close={close}>
      <form
        className="settings"
        onSubmit={(e) => {
          e.preventDefault()
          const clean = JSON.parse(
            JSON.stringify({
              ...draft,
              algorithm: 2,
              treatment: draft.verbatim ? undefined : draft.treatment,
            }),
          )
          apply(clean)
        }}
      >
        <label className="check">
          <input
            type="checkbox"
            checked={draft.verbatim}
            onChange={(e) => set({ ...draft, verbatim: e.target.checked })}
          />{' '}
          Preserve exact case and layout
        </label>
        {!draft.verbatim && (
          <div>
            <h3>Word breaks</h3>
            <p>Choose where a stack or weight change may begin.</p>
            <div className="breaks">
              {chars.map((g, i) => (
                <React.Fragment key={i}>
                  {i > 0 && (
                    <button
                      type="button"
                      aria-label={'Break before character ' + (i + 1)}
                      aria-pressed={draft.boundaries.includes(i)}
                      onClick={() => toggle(i)}
                      disabled={!draft.boundaries.includes(i) && draft.boundaries.length >= 8}
                    >
                      /
                    </button>
                  )}
                  {g}
                </React.Fragment>
              ))}
            </div>
            <div className="row">
              {(hint.suggested.length > 0 || hint.explicit.length > 0) && (
                <button
                  className="link"
                  type="button"
                  onClick={() =>
                    set({
                      ...draft,
                      boundaries: hint.suggested.length ? hint.suggested : hint.explicit,
                    })
                  }
                >
                  Use suggested breaks
                </button>
              )}
              <button type="button" className="link" onClick={() => set({ ...draft, boundaries: [] })}>
                Clear breaks
              </button>
            </div>
          </div>
        )}
        <div className="row options">
          <label>
            Layout
            <select
              disabled={draft.verbatim}
              value={draft.treatment ?? ''}
              onChange={(e) =>
                set({ ...draft, treatment: (e.target.value || undefined) as Brief['treatment'] })
              }
            >
              <option value="">All layouts</option>
              {Object.entries(labels).map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Aspect
            <select
              value={draft.aspect ?? 'any'}
              onChange={(e) => set({ ...draft, aspect: e.target.value as Brief['aspect'] })}
            >
              <option value="any">Any shape</option>
              <option value="wide">Wide</option>
              <option value="square">Square</option>
            </select>
          </label>
        </div>
        <label>
          Family
          <select
            value={draft.family ?? ''}
            onChange={(e) => set({ ...draft, family: e.target.value || undefined })}
          >
            <option value="">All available families</option>
            {[...new Set(faces.map((f) => f.family))].map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
        <details className="metrics">
          <summary>Browse font inventory</summary>
          <p>
            14 families are bundled. Remaining entries are from a metadata snapshot and need review
            before use.
          </p>
          <input
            type="search"
            aria-label="Search fonts"
            placeholder="Search families"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              setPage(0)
            }}
          />
          <div className="fontList">
            {matches.items.map((f) => (
              <button
                type="button"
                disabled={!f.assets.length}
                key={f.family}
                onClick={() => set({ ...draft, family: f.family })}
              >
                {f.family}
                <span>{f.status}</span>
              </button>
            ))}
          </div>
          <div className="row">
            <button type="button" disabled={!page} onClick={() => setPage(page - 8)}>
              Previous
            </button>
            <span className="spacer" />
            {matches.total} families
            <span className="spacer" />
            <button type="button" disabled={!matches.next} onClick={() => setPage(page + 8)}>
              Next
            </button>
          </div>
        </details>
        <label>
          Seed
          <div className="row">
            <input
              type="number"
              min={0}
              required
              max={4294967295}
              value={draft.seed}
              onChange={(e) => set({ ...draft, seed: Number(e.target.value) })}
            />
            <button
              type="button"
              className="border icon"
              title="Random seed"
              aria-label="Random seed"
              onClick={() => set({ ...draft, seed: randomSeed() })}
            >
              <Dices size={18} />
            </button>
          </div>
        </label>
        <button className="primary">Generate sheet</button>
      </form>
    </Modal>
  )
}
