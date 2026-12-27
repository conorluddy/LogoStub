# Use HarfBuzz for shaping and paths

The Node adapter and browser worker use harfbuzzjs 0.10.0 (HarfBuzz 12.3.2). The browser explicitly supplies the package's 381,964-byte WASM file. Both use the same path callback, quantise coordinates to 100,000 ticks per em with Math.round, normalise negative zero and release each buffer, font, face and blob. Font bytes are verified before shaping. The adapters never query installed fonts.

In the initial local Chromium 145 / Node 22.19 run, the six samples matched exactly in fresh workers (77 ms then 40 ms including worker creation, module load, shaping and transfer via a local Vite server). The isolated Node import plus first Afterset shape took 85 ms and process peak RSS was 102,288 KiB. These are development observations, not p95 targets. Browser process peak memory remains to be profiled.

Run `npm test` to check the pinned glyphs, cluster mapping, native advances, offsets, extents and paths. Tests include precomposed and decomposed accents, two variable weights, missing glyphs and a changed digest. The static uppercase reference advances by 4,690 font units.

The fixture pack uses locally archived OFL distributions. Each file and notice is pinned by SHA-256. Source links point to family directories for provenance, without claiming a particular upstream Git revision. Verify source commits separately before any catalogue publication. The Python pack script rebuilds metadata only from already reviewed local files. No system font installation or Python runtime is needed to run the app.
