import { LocalProjects } from './LocalProjects.tsx'
import type { Slot } from './storage.ts'
import brand from './brand.svg?inline'
import { SheetExports, ProofViewer, CompareDownload } from './Exports.tsx'
import { FileDown } from 'lucide-react'
import { parsePortable, readPortable, serialize } from '../../../packages/engine/portable.ts'
import { hash } from '../../../packages/contracts/index.ts'
import { Round, useExposure } from './Round.tsx'
import { Check, CheckSquare, GitBranch, Undo2 } from 'lucide-react'
import type { Evolution, Feedback } from '../../../packages/contracts/index.ts'
import { recordFeedback } from '../../../packages/engine/feedback.ts'
import { run } from './jobs.ts'
import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  LayoutGrid,
  Heart,
  History,
  FolderOpen,
  Download,
  SlidersHorizontal,
  Shuffle,
  ChevronDown,
  ChevronRight,
  Sun,
  Moon,
  Info,
  X,
  LoaderCircle,
  Layers,
  Trash2,
  ArrowRight,
} from 'lucide-react'
import type { Brief, Project, Recipe, Scene } from '../../../packages/contracts/index.ts'
import { limits, validateName } from '../../../packages/contracts/index.ts'
import { lookup } from '../../../packages/catalogue/index.ts'
import { appendSheet, favourite, addVariant } from '../../../packages/engine/project.ts'
import { example } from '../../../packages/engine/generate.ts'
import { suggestions, moods } from '../../../packages/engine/analyse.ts'
import { labels } from '../../../packages/engine/compose.ts'
import { Mark, Fav, Modal, number } from './common.tsx'
import { Inspector } from './Inspector.tsx'
import { Settings, randomSeed } from './Settings.tsx'
import { generateSheet, cancel, resolveRecipes } from './jobs.ts'
import {
  LocalConflict,
  fileName,
  openLocal,
  saveLocal,
  newSlot,
  rememberView,
  download,
} from './storage.ts'
import './style.css'

type Tab = 'Explore' | 'Favourites' | 'Variants'
type Popup = 'projects' | 'exports' | 'compare' | 'round' | 'settings' | 'history' | 'clear' | 'about'
const notices =
  (globalThis as typeof globalThis & { inlineNotices?: string }).inlineNotices ??
  import.meta.env.BASE_URL + 'notices.txt'
function App() {
  const [project, setProject] = useState<Project>()
  const [scenes, setScenes] = useState<Record<string, Scene>>({})
  const [active, setActive] = useState(0)
  const [tab, setTab] = useState<Tab>('Explore')
  const [brief, setBrief] = useState(example)
  const [popup, show] = useState<Popup>()
  const [readOnly, viewProofs] = useState<{ proofs: Scene[]; reason: string }>()
  const [detail, inspect] = useState<number>()
  const [progress, setProgress] = useState('Loading fonts')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState<Project>()
  const [storageError, setStorageError] = useState<Error>()
  const [initialSlot] = useState(newSlot)
  const slot = useRef<Slot>(initialSlot)
  const [dark, setDark] = useState(false)
  const [columns, setColumns] = useState(4)
  const [focus, setFocus] = useState(0)
  const file = useRef<HTMLInputElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const sheet = project?.sheets[active]
  const busy = Boolean(progress)
  const [selecting, selectMode] = useState(false)
  const views = useExposure(tab === 'Explore' ? sheet : undefined)
  const votes: Feedback = project?.feedback?.find(
    (v) => v.sheetId === sheet?.id && v.actor === 'human',
  ) ?? {
    sheetId: sheet?.id ?? '',
    actor: 'human',
    viewed: [],
    selected: [],
    rejected: [],
    reset: false,
  }
  function vote(id: string, kind: 'selected' | 'rejected' = 'selected') {
    if (!project || busy) return
    const next = {
      ...votes,
      selected: votes.selected.filter((i) => i !== id),
      rejected: votes.rejected.filter((i) => i !== id),
      viewed: [...new Set([...votes.viewed, ...views.current, id])],
    }
    if (!votes[kind].includes(id)) next[kind].push(id)
    remember(recordFeedback(project, next))
  }
  async function evolve(request: Evolution) {
    if (!project) return
    show(undefined)
    setError('')
    setProgress('Creating a new round')
    try {
      const generated = await run({ project, evolution: request }, record)
      const p = appendSheet(project, generated.sheet, generated.recipes)
      setScenes((previous) => ({
        ...previous,
        ...Object.fromEntries(generated.scenes.map((s) => [s.recipeId, s])),
      }))
      remember(p)
      choose(p.sheets.length - 1, p)
    } catch (e) {
      report(e)
    } finally {
      setProgress('')
    }
  }
  function storageIssue(e: unknown) {
    setStorageError(
      e instanceof Error && e.name === 'Error'
        ? e
        : new Error('Local save unavailable. Download your project to keep it.'),
    )
  }
  function remember(p: Project) {
    setProject(p)
    const target = slot.current
    saveLocal(target, p)
      .then(() => {
        if (target !== slot.current) return
        setStorageError(undefined)
        setSaved(p)
      })
      .catch((e) => {
        if (target === slot.current) storageIssue(e)
      })
  }
  useEffect(() => {
    if (!sheet) return
    const target = slot.current
    void rememberView(target, { active: sheet.id, columns, dark }).catch((e) => {
      if (target === slot.current) storageIssue(e)
    })
  }, [dark, columns, sheet?.id, slot.current.id])
  function openTab(t: Tab) {
    selectMode(false)
    setTab(t)
    setFocus(0)
    inspect(undefined)
    show(undefined)
  }
  function choose(index: number, p = project!) {
    setActive(index)
    setBrief(p.sheets[index].brief)
    openTab('Explore')
  }
  function record(done: number, total: number) {
    setProgress('Rendering ' + done + ' / ' + total)
  }
  function report(e: unknown) {
    setError(
      e instanceof Error && e.name !== 'ZodError'
        ? e.message
        : 'This project has missing or incompatible fields.',
    )
  }
  async function generate(b: Brief, reset = false) {
    show(undefined)
    setError('')
    setProgress('Preparing designs')
    try {
      validateName(b.name)
      const result = await generateSheet(b, record)
      const p = appendSheet(reset ? undefined : project, result.sheet, result.recipes)
      remember(p)
      setScenes((old) => ({
        ...(reset ? {} : old),
        ...Object.fromEntries(result.scenes.map((s) => [s.recipeId, s])),
      }))
      choose(
        p.sheets.findIndex((s) => s.id === result.sheet.id),
        p,
      )
    } catch (e) {
      report(e)
    } finally {
      setProgress('')
    }
  }
  async function load(
    p: Project,
    proofs: Scene[] = p.proofs?.map((o) => o.scene) ?? [],
    local?: NonNullable<Awaited<ReturnType<typeof openLocal>>>,
  ) {
    let next: Scene[]
    try {
      next = await resolveRecipes(p.recipes, record)
    } catch (e) {
      if (!proofs.length || !(e instanceof Error) || e.message.startsWith('Cancelled')) throw e
      viewProofs({ proofs, reason: e.message })
      return
    }
    const byId = new Map(next.map((s) => [s.recipeId, s]))
    for (const s of proofs)
      if (!byId.has(s.recipeId) || hash(byId.get(s.recipeId)) !== hash(s))
        throw Error('A frozen proof differs from the editable design. The file was not opened.')
    slot.current = local?.slot ?? newSlot()
    const view = local?.view
    const index = p.sheets.findIndex((s) => s.id === view?.active)
    setScenes(Object.fromEntries(next.map((s) => [s.recipeId, s])))
    if (local?.slot.version) {
      setProject(p)
      setSaved(p)
      setStorageError(undefined)
    } else remember(p)
    choose(index >= 0 ? index : p.sheets.length - 1, p)
    if (view) {
      setDark(!!view.dark)
      if ([2, 4, 8].includes(view.columns)) setColumns(view.columns)
    }
    if (p.variants.length) openTab('Variants')
  }
  async function restore(key?: string) {
    show(undefined)
    setError('')
    setProgress('Opening project')
    try {
      const data = await openLocal(key).catch((e) => {
        storageIssue(e)
        return undefined
      })
      if (data) {
        const content = readPortable(data.project)
        if (content.kind === 'proof') viewProofs(content)
        else await load(content.project, content.proofs, data)
      } else if (!key) await generate(example, true)
    } catch (e) {
      report(e)
    } finally {
      setProgress('')
    }
  }
  function blank() {
    slot.current = newSlot()
    setProject(undefined)
    setSaved(undefined)
    setScenes({})
    setBrief({ ...example, name: '', boundaries: [], count: 64, algorithm: 2 })
    setActive(0)
    setError('')
    setStorageError(undefined)
    openTab('Explore')
  }
  useEffect(() => {
    void restore()
  }, [])
  async function importProject(f: File) {
    setError('')
    setProgress('Opening project')
    try {
      if (f.size > limits.project) throw new Error('Choose a project under 20 MiB.')
      const data = parsePortable(await f.text())
      if (data.kind === 'proof') viewProofs(data)
      else await load(data.project, data.proofs)
    } catch (e) {
      report(e)
    } finally {
      setProgress('')
    }
  }
  function save() {
    if (!project || !sheet) return
    try {
      download(
        serialize(project),
        'application/json',
        fileName(sheet.brief.name) + '-v' + project.revision + '.wordmark.json',
      )
    } catch (e) {
      report(e)
    }
  }
  function pin(id: string) {
    if (project && !busy) remember(favourite(project, id))
  }
  function variant(r: Recipe, s: Scene) {
    const p = addVariant(project!, ids[detail!], r)
    remember(p)
    setScenes((old) => ({ ...old, [r.id]: s }))
    openTab('Variants')
  }
  const byId = new Map(project?.recipes.map((r) => [r.id, r]))
  const parents = new Set(project?.variants.map((v) => v.parent))
  const ids =
    tab === 'Favourites'
      ? (project?.favourites ?? [])
      : tab === 'Variants'
        ? [...new Set(project?.variants.flatMap((v) => [v.parent, v.child]))]
        : (sheet?.rows.map((r) => r.recipeId) ?? [])
  const items = ids.map((id) => {
    const recipe = byId.get(id)!
    const origin = sheet?.rows.some((r) => r.recipeId === id)
      ? sheet
      : project?.sheets.find((s) => s.rows.some((r) => r.recipeId === id))
    const n = origin?.rows.find((r) => r.recipeId === id)?.number
    const label = n
      ? number(n)
      : 'V' + number((project?.variants.findIndex((v) => v.child === id) ?? 0) + 1)
    return { id, recipe, origin, label, scene: scenes[id], star: project!.favourites.includes(id) }
  })
  const selected = detail === undefined ? undefined : items[detail]
  function navigate(e: React.KeyboardEvent, i: number) {
    const cols = getComputedStyle(grid.current!).gridTemplateColumns.split(' ').length
    const delta: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowDown: cols,
      ArrowUp: -cols,
      Home: -i,
      End: ids.length - 1 - i,
    }
    if (e.key === ' ') {
      e.preventDefault()
      if (tab === 'Explore') {
        selectMode(true)
        vote(ids[i])
      } else pin(ids[i])
      return
    }
    if (!Object.hasOwn(delta, e.key)) return
    e.preventDefault()
    const next = Math.max(0, Math.min(ids.length - 1, i + delta[e.key]))
    setFocus(next)
    grid.current?.querySelectorAll<HTMLButtonElement>('.tileOpen')[next].focus()
  }
  return (
    <>
      <header>
        <div className="shell header">
          <button className="logo" onClick={() => openTab('Explore')}>
            <img src={brand} width="34" height="34" alt="" />
            LogoStub
          </button>
          <nav aria-label="Workspace">
            <button aria-pressed={tab === 'Explore'} onClick={() => openTab('Explore')}>
              <LayoutGrid />
              Explore
            </button>
            <button aria-pressed={tab === 'Favourites'} onClick={() => openTab('Favourites')}>
              <Heart />
              Favourites <span className="count">{project?.favourites.length ?? 0}</span>
            </button>
            {!!project?.variants.length && (
              <button aria-pressed={tab === 'Variants'} onClick={() => openTab('Variants')}>
                <Layers />
                Variants
              </button>
            )}
          </nav>
          <div className="actions">
            <input
              type="file"
              ref={file}
              hidden
              accept=".json,application/json"
              aria-label="Import project"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void importProject(f)
                e.target.value = ''
              }}
            />
            <button
              className="open"
              disabled={busy}
              onClick={() => file.current?.click()}
              title="Open project"
              aria-label="Open project"
            >
              <FolderOpen />
              <span>Open project</span>
            </button>
            <button
              className="black"
              disabled={!project}
              onClick={save}
              aria-label="Save project"
              title="Save project"
            >
              <Download />
              <span>Save project</span>
            </button>
          </div>
        </div>
      </header>
      <main className="shell">
        {tab === 'Explore' && (
          <form
            className="toolbar"
            onSubmit={(e) => {
              e.preventDefault()
              if (!busy) void generate({ ...brief, algorithm: 2, seed: randomSeed() })
            }}
          >
            <label className="name">
              Brand name
              <input
                autoComplete="off"
                maxLength={1024}
                placeholder="Enter a name"
                value={brief.name}
                onChange={(e) => {
                  const name = e.target.value
                  setBrief({ ...brief, name, boundaries: suggestions(name).explicit.slice(0, 8) })
                }}
              />
            </label>
            <label>
              Style
              <div className="select">
                <select
                  value={brief.mood}
                  onChange={(e) => setBrief({ ...brief, mood: e.target.value })}
                >
                  <option value="">All styles</option>
                  {moods.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
                <ChevronDown />
              </div>
            </label>
            <label>
              Sheet size
              <div className="select">
                <select
                  value={brief.count}
                  onChange={(e) => setBrief({ ...brief, count: +e.target.value })}
                >
                  {[...new Set([16, 36, 64, 100, brief.count])].map((n) => (
                    <option key={n} value={n}>
                      {n} designs
                    </option>
                  ))}
                </select>
                <ChevronDown />
              </div>
            </label>
            <button
              className="border filters"
              type="button"
              disabled={busy}
              onClick={() => show('settings')}
              aria-label="Generation settings"
              title="Word breaks, case and seed"
            >
              <SlidersHorizontal />
            </button>
            {busy ? (
              <button
                key="cancel"
                type="button"
                className="primary"
                onClick={(e) => {
                  e.preventDefault()
                  cancel()
                }}
              >
                <X />
                Cancel
              </button>
            ) : (
              <button className="primary" type="submit">
                <Shuffle />
                Generate
              </button>
            )}
          </form>
        )}
        <div className="status" role="status">
          {progress && (
            <span>
              <LoaderCircle className="spin" />
              {progress}
            </span>
          )}
          {!busy && error && (
            <span className="error">
              {error}
              <button onClick={() => setError('')} aria-label="Dismiss error">
                <X />
              </button>
            </span>
          )}
          {storageError && (
            <span className="error">
              {storageError.message}
              {project &&
                (storageError instanceof LocalConflict ? (
                  <button
                    className="link"
                    onClick={() => {
                      slot.current = newSlot()
                      remember(project)
                    }}
                  >
                    Save a copy
                  </button>
                ) : (
                  <button className="link" onClick={save}>
                    Download project
                  </button>
                ))}
            </span>
          )}
          {!busy && !error && sheet?.warnings.map((w) => <span key={w}>{w}</span>)}
        </div>
        <div className="sheetBar">
          {tab === 'Explore' ? (
            <>
              <button
                className="sheetTitle"
                title="Sheet history"
                disabled={busy}
                onClick={() => show('history')}
              >
                <h1>{sheet ? 'Sheet ' + number(active + 1) : 'New project'}</h1>
                <ChevronDown />
              </button>
              <span className="meta">
                <span className="dot" /> {items.length} designs
              </span>
            </>
          ) : (
            <>
              <h1>{tab}</h1>
              <span className="meta">{items.length} designs</span>
            </>
          )}
          <span className="spacer" />
          {tab === 'Explore' && sheet && (
            <button
              className="selectToggle"
              disabled={busy}
              aria-pressed={selecting}
              onClick={() => selectMode(!selecting)}
            >
              <CheckSquare />
              {selecting ? 'Done' : 'Select'}
            </button>
          )}
          {sheet && tab === 'Explore' && (
            <button
              className="icon exportSheet"
              aria-label="Export sheet"
              title="Export sheet"
              disabled={busy}
              onClick={() => show('exports')}
            >
              <FileDown />
            </button>
          )}
          <div className="tools">
            <div className="switch" aria-label="Preview background">
              <button
                title="Light background"
                aria-label="Light background"
                aria-pressed={!dark}
                onClick={() => setDark(false)}
              >
                <Sun />
              </button>
              <button
                title="Dark background"
                aria-label="Dark background"
                aria-pressed={dark}
                onClick={() => setDark(true)}
              >
                <Moon />
              </button>
            </div>
            <div className="divider" />
            <div className="switch" aria-label="Grid columns">
              {[2, 4, 8].map((n) => (
                <button
                  key={n}
                  aria-label={n + ' columns'}
                  title={n + ' columns'}
                  aria-pressed={columns === n}
                  onClick={() => setColumns(n)}
                >
                  <GridIcon n={n} />
                </button>
              ))}
            </div>
          </div>
        </div>
        <div
          ref={grid}
          role="group"
          aria-label={tab + ' designs'}
          className={'grid grid' + columns + (dark ? ' reverse' : '')}
        >
          {items.map(({ id, scene, recipe, star, label }, i) => (
            <article
              key={id}
              data-recipe={id}
              className={
                'tile ' +
                (selecting && votes.selected.includes(id)
                  ? 'picked'
                  : selecting && votes.rejected.includes(id)
                    ? 'rejected'
                    : '')
              }
            >
              <button
                className="tileOpen"
                tabIndex={i === Math.min(focus, items.length - 1) ? 0 : -1}
                onKeyDown={(e) => navigate(e, i)}
                onFocus={() => {
                  setFocus(i)
                  views.current.add(id)
                }}
                aria-label={
                  (selecting ? 'Select ' : 'Inspect ') +
                  label +
                  ' • ' +
                  lookup(recipe.runs[0].asset).family +
                  ' • ' +
                  recipe.source
                }
                aria-pressed={selecting ? votes.selected.includes(id) : undefined}
                onClick={() => (selecting ? vote(id) : inspect(i))}
              >
                <span className="tileNumber">
                  {label}
                  {tab === 'Variants' && parents.has(id) ? ' / Original' : ''}
                </span>
                <Mark scene={scene} />
                <span className="caption">
                  {lookup(recipe.runs[0].asset).family} · {labels[recipe.treatment]}
                </span>
              </button>
              {selecting ? (
                <>
                  <button
                    className="icon reject"
                    title="Reject"
                    aria-label={'Reject ' + label}
                    aria-pressed={votes.rejected.includes(id)}
                    onClick={() => vote(id, 'rejected')}
                  >
                    <X />
                  </button>
                  {votes.selected.includes(id) && (
                    <span className="tick">
                      <Check />
                    </span>
                  )}
                </>
              ) : (
                <Fav active={star} toggle={() => pin(id)} label={label} />
              )}
            </article>
          ))}
        </div>
        {selecting && (
          <div className="selectionBar">
            <span>
              {votes.selected.length} selected · {votes.rejected.length} rejected
            </span>
            <span className="spacer" />
            <button
              className="border"
              disabled={!votes.selected.length}
              onClick={() => show('compare')}
            >
              Compare
            </button>
            <button
              className="primary"
              disabled={!votes.selected.length || busy}
              onClick={() => show('round')}
            >
              <GitBranch />
              Evolve
            </button>
          </div>
        )}
        {sheet?.round && tab === 'Explore' && (
          <div className="parentBar">
            <button
              className="border"
              onClick={() =>
                choose(project!.sheets.findIndex((s) => s.id === sheet.round!.votes.sheetId))
              }
            >
              <Undo2 />
              Return to parent sheet
            </button>
            <span>
              From {sheet.round.votes.selected.length} parents · {sheet.round.locks.length} locks ·{' '}
              {sheet.round.votes.actor}
            </span>
          </div>
        )}
        {!busy && !items.length && (
          <section className="empty">
            {tab === 'Favourites' ? (
              <>
                <Heart />
                <h2>No favourites yet</h2>
                <p>Use the heart on a design to keep it here.</p>
                <button className="border" onClick={() => openTab('Explore')}>
                  Explore designs
                  <ArrowRight />
                </button>
              </>
            ) : (
              <button className="border" onClick={() => generate(example, true)}>
                Load example
              </button>
            )}
          </section>
        )}
        <footer>
          <button disabled={busy} onClick={() => show('history')}>
            <History /> Sheet history
          </button>
          <span className="spacer" />
          {project && !storageError && (
            <span className="saved" role="status">
              {saved === project ? 'Saved locally' : 'Saving…'}
            </span>
          )}
          <span className="spacer" />
          <button onClick={() => show('about')}>
            <Info /> About &amp; shortcuts
          </button>
        </footer>
      </main>
      {popup === 'exports' && sheet && project && (
        <SheetExports sheet={sheet} project={project} scenes={scenes} close={() => show(undefined)} />
      )}
      {readOnly && <ProofViewer {...readOnly} close={() => viewProofs(undefined)} />}
      {popup === 'round' && sheet && (
        <Round
          votes={{ ...votes, viewed: [...new Set([...votes.viewed, ...views.current])] }}
          scenes={scenes}
          sheet={sheet}
          close={() => show(undefined)}
          run={evolve}
        />
      )}
      {popup === 'compare' && (
        <Modal wide title="Compare selection" close={() => show(undefined)}>
          <div className={'compareGrid ' + (dark ? 'reverse' : '')}>
            {items
              .filter((i) => votes.selected.includes(i.id))
              .map((i) => (
                <div key={i.id}>
                  <span className="mono">{i.label}</span>
                  <Mark scene={i.scene} />
                </div>
              ))}
          </div>
          <CompareDownload
            scenes={items.filter((i) => votes.selected.includes(i.id)).map((i) => i.scene)}
          />
        </Modal>
      )}
      {popup === 'settings' && (
        <Settings brief={brief} apply={(b) => generate(b)} close={() => show(undefined)} />
      )}
      {popup === 'projects' && (
        <LocalProjects
          current={slot.current.id}
          create={blank}
          select={(id) => void restore(id)}
          open={() => {
            show(undefined)
            file.current?.click()
          }}
          close={() => show(undefined)}
        />
      )}
      {popup === 'history' && (
        <Modal title="Sheet history" close={() => show(undefined)}>
          <button className="localLibrary" onClick={() => show('projects')}>
            <FolderOpen />
            Local projects
            <span className="spacer" />
            <ChevronRight />
          </button>
          <div className="history">
            {project?.sheets
              .map((s, i) => (
                <button key={s.id} aria-pressed={active === i} onClick={() => choose(i)}>
                  <span className="mono">{number(i + 1)}</span>
                  <strong>
                    {s.brief.name}
                    {s.round
                      ? ' · From ' +
                        number(
                          project.sheets.findIndex((prev) => prev.id === s.round!.votes.sheetId) + 1,
                        )
                      : ''}
                  </strong>
                  <span>{s.rows.length} designs</span>
                  <ChevronRight />
                </button>
              ))
              .reverse()}
          </div>
          <div className="dialogFoot">
            <button className="link" disabled={!project} onClick={() => show('clear')}>
              <Trash2 />
              Clear local project
            </button>
            <span className="spacer" />
            <button className="black" disabled={!project} onClick={save}>
              <Download />
              Save project
            </button>
          </div>
        </Modal>
      )}
      {popup === 'clear' && (
        <Modal title="Clear local project?" close={() => show(undefined)}>
          <div className="settings">
            <p>
              This removes the current sheets, variants and favourites from this browser. Download a
              copy first to keep them.
            </p>
            <button className="border" onClick={save}>
              Save project
            </button>
            <button
              className="primary"
              onClick={async () => {
                try {
                  await saveLocal(slot.current, null)
                  blank()
                } catch (e) {
                  show(undefined)
                  storageIssue(e)
                }
              }}
            >
              Clear project
            </button>
          </div>
        </Modal>
      )}
      {popup === 'about' && (
        <Modal title="About LogoStub" close={() => show(undefined)}>
          <div className="settings">
            <p>
              LogoStub is a wordmark studio with 14 bundled families. Your words and favourites stay in
              this browser. Imports open as separate projects. Use Sheet history to switch projects and
              download a file for a permanent backup.
            </p>
            <p>
              Use arrow keys to navigate, Enter to inspect, Space to select and Escape to close. Set
              word breaks under generation settings to unlock split and stacked layouts.
            </p>
            <p>
              SVG exports use outlines and need no installed fonts. Fonts are distributed with their{' '}
              <a href={notices} target="_blank" rel="noreferrer">
                licence notices
              </a>
              .
            </p>
            {import.meta.env.PROD && location.protocol !== 'file:' && (
              <a href={import.meta.env.BASE_URL + 'LogoStub.html'} download="LogoStub.html">
                Download the offline app
              </a>
            )}
            <a href="https://github.com/conorluddy/LogoStub" target="_blank" rel="noreferrer">
              LogoStub on GitHub ↗
            </a>
          </div>
        </Modal>
      )}
      {selected && (
        <Inspector
          key={selected.id}
          title={'Design ' + selected.label}
          scene={selected.scene}
          original={selected.recipe}
          sheet={selected.origin}
          dark={dark}
          close={() => inspect(undefined)}
          previous={() => inspect((detail! + items.length - 1) % items.length)}
          next={() => inspect((detail! + 1) % items.length)}
          star={selected.star}
          toggle={() => {
            pin(selected.id)
            if (tab === 'Favourites') inspect(undefined)
          }}
          save={variant}
        />
      )}
    </>
  )
}
function GridIcon({ n }: { n: number }) {
  const size = n === 2 ? 2 : n === 4 ? 3 : 4
  return (
    <svg viewBox="0 0 18 18" width={18} height={18} fill="currentColor" aria-hidden="true">
      {Array.from({ length: size * size }, (_, i) => (
        <rect
          key={i}
          x={1 + ((i % size) * 16) / size}
          y={1 + (Math.floor(i / size) * 16) / size}
          width={16 / size - 1.3}
          height={16 / size - 1.3}
          rx={0.65}
        />
      ))}
    </svg>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
if (import.meta.env.PROD && location.protocol !== 'file:' && 'serviceWorker' in navigator) {
  void navigator.serviceWorker
    .register(import.meta.env.BASE_URL + 'sw.js')
    .catch(() => console.warn('Offline cache unavailable'))
}
