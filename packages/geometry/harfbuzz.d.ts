declare module 'harfbuzzjs' {
  export type HarfBuzz = {
    version_string(): string
    createBlob(bytes: Uint8Array): { destroy(): void }
    createFace(
      blob: ReturnType<HarfBuzz['createBlob']>,
      index: number,
    ): { upem: number; destroy(): void }
    createFont(face: ReturnType<HarfBuzz['createFace']>): {
      setVariations(axes: Record<string, number>): void
      glyphToJson(gid: number): { type: string; values: number[] }[]
      glyphExtents(
        gid: number,
      ): { xBearing: number; yBearing: number; width: number; height: number } | null
      destroy(): void
    }
    createBuffer(): {
      addText(text: string): void
      setDirection(dir: string): void
      setLanguage(language: string): void
      setScript(script: string): void
      json(): { g: number; cl: number; dx: number; dy: number; ax: number; ay: number }[]
      destroy(): void
    }
    shape(
      font: ReturnType<HarfBuzz['createFont']>,
      buffer: ReturnType<HarfBuzz['createBuffer']>,
      features: string,
    ): void
  }
  const hb: Promise<HarfBuzz>
  export default hb
}
declare module 'harfbuzzjs/hb.js' {
  const init: (options: { wasmBinary: Uint8Array }) => Promise<unknown>
  export default init
}
declare module 'harfbuzzjs/hbjs.js' {
  const bind: (instance: unknown) => import('harfbuzzjs').HarfBuzz
  export default bind
}
