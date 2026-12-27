# LogoStub

[Open the studio](https://conorluddy.github.io/LogoStub/) · [Offline edition](https://conorluddy.github.io/LogoStub/LogoStub.html) · [Local MCP guide](docs/mcp.md)

LogoStub turns a name into a numbered sheet of wordmarks. Pick a few directions, try another round with the parts you like locked, and refine individual gaps before exporting outlines. The studio runs in your browser and includes 14 font families. It needs no account, model or server process.

[![LogoStub showing 16 Afterset designs, from script and serif to stacked capitals](docs/studio.png)](https://conorluddy.github.io/LogoStub/)

## Try a name

1. Replace **Afterset** with your brand name and choose **Generate**. Try **Sunsetlab** with the suggested breaks in **Generation settings** to compare a square grid with a three-line stack.
2. Open a tile to change its face, layout, case or tracking. **Save variant** keeps the original. The heart adds a favourite and has no effect on future ranking.
3. Choose **Select** to mark parents and reject alternatives. **Compare** puts the choices together. **Evolve** opens a new sheet with optional locks. Revisit an earlier sheet by clicking its title.
4. Choose **Adjust spacing** on a fixed baseline. Pair spacing moves the following letters together. A local move shifts only the right cluster. Try 9 or 16 proofs before committing.
5. Download an outlined SVG or use the arrow beside it for PNG, optimised SVG or a portable design file. **Export sheet** creates a paginated vector PDF with the original numbers.

Arrow keys move between tiles. Enter opens the focused design, Space selects a parent and Escape closes a dialog.

### A lettering example

Open **08** in the starting Afterset sheet. Set **Letter case** to uppercase and choose **Adjust spacing → Use Afterset spacing**. Enable **Experimental FT lettering** and compare the three joins with the original. The 0.328 em option joins F and T into a single contour. Undo restores the independent letters. The operation recognises only the pinned Space Grotesk Bold contours.

## Keep your work

LogoStub saves projects in this browser using IndexedDB. Choose **Sheet history → Local projects** to start a new project or reopen an earlier one. **Open project** imports a project or design as a separate copy. If another tab saves changes first, **Save a copy** keeps your edits separately. **Clear local project** removes only the current copy.

Browser storage can be cleared or evicted. Download a project file before switching computers or clearing site data. When storage is blocked you can still generate and download designs.

| File | Contents |
| --- | --- |
| Project JSON | Sheets, numbered recipes, edits, lineage, favourites, feedback and pinned font references |
| Project with proofs | The project plus frozen outlines of the selected sheet |
| Design JSON | One editable recipe with its dependencies and a frozen proof |
| SVG or PNG | Finished artwork with no font dependency |
| PDF | Up to 16 outlined wordmarks per page with optional captions |

Use **About & shortcuts → Download the offline app** for a self-contained HTML file. Open it in a browser and import your project JSON. With a matching font pack, LogoStub replays the editable recipe. If the required pack is unavailable, compatible frozen proofs can still be viewed and exported.

The website requests static files from its host. The studio does its analysis, shaping, rendering and saves locally. It includes no analytics. The optional [stdio MCP server](docs/mcp.md) is a separate local program. Your agent client controls what it sends to a model.

## Run locally

Use Node 22.19 or newer with npm. The pinned development version is in `.nvmrc`.

```sh
npm ci
npm run dev
```

Open the URL Vite prints. For a production build and the standalone file, run the following commands.

```sh
npm run build
npm run preview
```

The default production path is `/LogoStub/`. For a different mount, set `LOGOSTUB_BASE` to an absolute path with a trailing slash for both build and preview. The static site is in `apps/web/dist`. The standalone file is `output/LogoStub.html`.

## Verify changes

```sh
npx playwright install chromium
npm test
python3 pipelines/fonts/test_scout.py
```

The tests build the app, check schema and asset digests, compare HarfBuzz paths in Node and a real browser worker, exercise stdio interchange and offline recovery, and verify optical edits and exports. Browser screenshots and sample PDFs land in `test-results/`. For the full CI browser set, install Firefox and WebKit with `npx playwright install firefox webkit` and run `LOGOSTUB_ALL_BROWSERS=1 npm test`. Run `npm run benchmark` for a 50-brief Node timing run.

The [Pages workflow](.github/workflows/check.yml) tests pull requests. Successful builds of `main` deploy the tested static output to GitHub Pages. To roll back, revert the affected change on `main` and let the same checks run. Retain the original project files and font pack for replay.

## Scope

This is an early release for Latin-script names, digits and ordinary punctuation. Unsupported text is reported without substituting missing glyphs. The [inventory](pipelines/fonts/README.md) lists more families than the bundled set. Only 22 pinned font files from the 14 bundled families are used for rendering. There are 15 layout treatments. Availability depends on the name, approved breaks and font. A constrained search may return fewer designs than requested.

LogoStub scores are heuristics. Review spacing, readability and name availability before using artwork. CI checks Chromium, Firefox and WebKit. Real mobile devices and branded Safari still need a full review.

Font copyright and [SIL Open Font License notices](fixtures/v1/licenses) accompany the unmodified files. The [font metadata snapshot](packages/catalogue/inventory.LICENSE), [HarfBuzz notices](packages/geometry/notices) and bundled JavaScript dependencies retain their own terms. The production build includes a combined `notices.txt`.
