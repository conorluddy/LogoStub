import React, { useState } from 'react'
import { ArrowDownToLine, ChevronDown, ChevronLeft, ChevronRight, Download } from 'lucide-react'
import type { Project, Recipe, Scene, Sheet } from '../../../packages/contracts/index.ts'
import { lookup } from '../../../packages/catalogue/index.ts'
import { labels } from '../../../packages/engine/registry.ts'
import { designFile, serialize } from '../../../packages/engine/portable.ts'
import { freeze } from '../../../packages/engine/frozen.ts'
import { dimensions, render } from '../../../packages/render/index.ts'
import type { Output } from '../../../packages/render/index.ts'
import { sheetPdf } from '../../../packages/render/pdf.ts'
import { comparison } from '../../../packages/render/comparison.ts'
import { Mark, Modal } from './common.tsx'
import { download, fileName } from './storage.ts'

async function raster(scene: Scene, settings: Output) {
  const { width, height } = dimensions(scene, settings, true)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('PNG rendering is unavailable in this browser.')
  const image = new Image()
  const url = URL.createObjectURL(new Blob([render(scene, settings)], { type: 'image/svg+xml' }))
  try {
    image.src = url
    await image.decode()
    if (settings.paper) {
      ctx.fillStyle = settings.paper
      ctx.fillRect(0, 0, width, height)
    }
    ctx.drawImage(image, 0, 0, width, height)
    return await new Promise<Blob>((ok, fail) =>
      canvas.toBlob((data) => (data ? ok(data) : fail(Error('Try a smaller image.'))), 'image/png'),
    )
  } finally {
    URL.revokeObjectURL(url)
    canvas.width = 0
  }
}
type DesignProps = { scene: Scene; recipe?: Recipe; reverse?: boolean; disabled?: boolean }
export function DownloadBar({ scene, recipe, reverse, disabled }: DesignProps) {
  const [open, show] = useState(false)
  const ink = reverse ? '#ffffff' : '#141415'
  const name = fileName(scene.source) + '-' + scene.recipeId.slice(0, 8)
  return (
    <div className="downloadBar">
      <button
        className="primary"
        disabled={disabled}
        onClick={() => download(render(scene, { ink }), 'image/svg+xml', name + '.svg')}
      >
        <ArrowDownToLine /> Download SVG
      </button>
      <button
        className="primary"
        disabled={disabled}
        aria-label="Export options"
        title="PNG, SVG and design files"
        onClick={() => show(true)}
      >
        <ChevronDown />
      </button>
      {open && (
        <ExportDialog
          scene={scene}
          recipe={recipe}
          reverse={reverse}
          close={() => show(false)}
          name={name}
        />
      )}
    </div>
  )
}
function ExportDialog({
  scene,
  recipe,
  reverse,
  close,
  name,
}: DesignProps & { close: () => void; name: string }) {
  const [format, setFormat] = useState('png')
  const [width, size] = useState('1600')
  const [padding, pad] = useState('10')
  const [ink, colour] = useState(reverse ? '#ffffff' : '#141415')
  const [paper, background] = useState(reverse ? '#141415' : '#ffffff')
  const [transparent, alpha] = useState(true)
  const [error, warn] = useState('')
  const [busy, working] = useState(false)
  const output = {
    ink,
    paper: transparent ? undefined : paper,
    width: +width,
    padding: +padding / 100,
    optimised: format === 'optimised',
  }
  const design = format === 'design'
  let height: number | undefined,
    message = ''
  try {
    height = dimensions(scene, output, format === 'png').height
  } catch (e) {
    message = (e as Error).message
  }
  async function save() {
    working(true)
    warn('')
    try {
      if (design && recipe)
        download(serialize(designFile(recipe, scene)), 'application/json', name + '.design.json')
      else if (format === 'png') download(await raster(scene, output), 'image/png', name + '.png')
      else
        download(
          render(scene, output),
          'image/svg+xml',
          name + (output.optimised ? '.min' : '') + '.svg',
        )
      close()
    } catch (e) {
      warn((e as Error).message)
    } finally {
      working(false)
    }
  }
  return (
    <Modal title="Export design" close={close}>
      <form
        className="settings exportForm"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <label>
          File format
          <select value={format} onChange={(e) => setFormat(e.target.value)}>
            <option value="png">PNG image</option>
            <option value="svg">Editable SVG</option>
            <option value="optimised">Optimised SVG</option>
            {recipe && <option value="design">Design JSON</option>}
          </select>
        </label>
        {design ? (
          <p>
            Includes this design, its font references, edits and a frozen vector proof. Your other
            designs and votes stay private.
          </p>
        ) : (
          <>
            <div
              className={'exportPreview ' + (transparent ? 'checker' : '')}
              style={{ color: ink, backgroundColor: transparent ? undefined : paper }}
            >
              <Mark scene={scene} />
            </div>
            <div className="row options">
              <label>
                Width in pixels
                <input
                  required
                  type="number"
                  min={1}
                  max={16000}
                  value={width}
                  onChange={(e) => size(e.target.value)}
                />
              </label>
              <label>
                Padding (%)
                <input
                  type="number"
                  required
                  min={0}
                  max={100}
                  value={padding}
                  onChange={(e) => pad(e.target.value)}
                />
              </label>
            </div>
            <div className="row options">
              <label>
                Ink <output>{ink}</output>
                <input type="color" value={ink} onChange={(e) => colour(e.target.value)} />
              </label>
              <label>
                Paper <output>{transparent ? 'None' : paper}</output>
                <input
                  disabled={transparent}
                  type="color"
                  value={paper}
                  onChange={(e) => background(e.target.value)}
                />
              </label>
            </div>
            <label className="check">
              <input type="checkbox" checked={transparent} onChange={(e) => alpha(e.target.checked)} />{' '}
              Transparent background
            </label>
            {height && (
              <p>
                {width} × {height} px · Padding uses the ink height.
              </p>
            )}
            {message && <p role="alert">{message}</p>}
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={busy || (!design && !!message)}>
          <Download />
          {design
            ? 'Download design JSON'
            : format === 'png'
              ? 'Download PNG'
              : format === 'optimised'
                ? 'Download optimised SVG'
                : 'Download editable SVG'}
        </button>
      </form>
    </Modal>
  )
}
export function ProofViewer({
  proofs,
  reason,
  close,
}: {
  proofs: Scene[]
  reason: string
  close: () => void
}) {
  const [i, choose] = useState(0)
  const scene = proofs[i]
  return (
    <Modal title="Read-only proof" close={close}>
      <div className="settings">
        <p>{reason} You can export the frozen outlines. Reopen with the original pack to edit.</p>
        <div className="exportPreview">
          <Mark scene={scene} />
        </div>
        {proofs.length > 1 && (
          <div className="row">
            <button
              className="border"
              disabled={!i}
              aria-label="Previous proof"
              onClick={() => choose(i - 1)}
            >
              <ChevronLeft />
            </button>
            <span className="spacer" />
            {i + 1} / {proofs.length}
            <span className="spacer" />
            <button
              className="border"
              aria-label="Next proof"
              disabled={i === proofs.length - 1}
              onClick={() => choose(i + 1)}
            >
              <ChevronRight />
            </button>
          </div>
        )}
        <DownloadBar scene={scene} />
      </div>
    </Modal>
  )
}
export function SheetExports({
  sheet,
  project,
  scenes,
  close,
}: {
  sheet: Sheet
  project: Project
  scenes: Record<string, Scene>
  close: () => void
}) {
  const [captions, enable] = useState(true)
  const [error, warn] = useState('')
  const name = fileName(sheet.brief.name) + '-' + sheet.id.slice(0, 8)
  const items = sheet.rows.map((r) => scenes[r.recipeId])
  function emit(kind: 'pdf' | 'json') {
    try {
      if (kind === 'pdf') {
        const titles = sheet.rows.map(({ recipeId }) => {
          const r = project.recipes.find((r) => r.id === recipeId)!
          return lookup(r.runs[0].asset).family + '  /  ' + labels[r.treatment]
        })
        const data = sheetPdf(sheet, items, captions ? titles : undefined)
        download(new Blob([data], { type: 'application/pdf' }), 'application/pdf', name + '.pdf')
      } else
        download(
          serialize({ ...project, proofs: items.map(freeze) }),
          'application/json',
          name + '.proofs.json',
        )
      close()
    } catch (e) {
      warn((e as Error).message)
    }
  }
  return (
    <Modal title="Export sheet" close={close}>
      <div className="settings">
        <h3>
          {sheet.brief.name} · {items.length} designs
        </h3>
        <p>
          The PDF keeps your sheet numbers and uses vector outlines on {Math.ceil(items.length / 16)}{' '}
          {items.length <= 16 ? 'page' : 'pages'}.
        </p>
        <label className="check">
          <input type="checkbox" checked={captions} onChange={(e) => enable(e.target.checked)} />{' '}
          Include family and layout captions
        </label>
        <button className="primary" onClick={() => emit('pdf')}>
          <Download />
          Download sheet PDF
        </button>
        <p>
          For offline handoff, save the whole project with frozen previews of this sheet. They can be
          viewed without the font pack.
        </p>
        <button className="border" onClick={() => emit('json')}>
          Save project with proofs
        </button>
        {error && <p role="alert">{error}</p>}
      </div>
    </Modal>
  )
}
export function CompareDownload({ scenes }: { scenes: Scene[] }) {
  const [equal, set] = useState(false)
  const [error, warn] = useState('')
  return (
    <div className="dialogFoot compareFoot">
      <label className="check">
        <input type="checkbox" checked={equal} onChange={(e) => set(e.target.checked)} /> Match ink
        height
      </label>
      <span className="spacer" />
      {scenes.length <= 8 ? (
        <button
          className="border"
          onClick={() => {
            try {
              download(
                comparison(scenes, undefined, equal),
                'image/svg+xml',
                fileName(scenes[0].source) + '-comparison.svg',
              )
              warn('')
            } catch (e) {
              warn((e as Error).message)
            }
          }}
        >
          Download comparison
        </button>
      ) : (
        <p>Choose up to eight for a comparison file.</p>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
