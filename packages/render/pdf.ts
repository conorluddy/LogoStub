import type { Scene, Sheet } from '../contracts/index.ts'
import { requireThat } from '../contracts/index.ts'
import { commands } from '../geometry/contours.ts'

// A small, deterministic PDF writer for a single layout. Only the captions use
// PDF base fonts. All specimens use the exact same outlines as the SVG renderer.
const decimal = (n: number) => String(Math.round(n * 1000) / 1000)
const literal = (s: string) => '(' + s.replace(/[^\x20-\x7e]/g, '?').replace(/[\\()]/g, '\\$&') + ')'
function unicode(s: string) {
  let data = 'FEFF'
  for (let i = 0; i < s.length; i++) data += s.charCodeAt(i).toString(16).padStart(4, '0')
  return '<' + data + '>'
}

function drawing(s: Scene, centerX: number, centerY: number, maxWidth: number, maxHeight: number) {
  const scale = Math.min(maxWidth / s.width, maxHeight / s.height)
  const originX = centerX - (s.left + s.width / 2) * scale,
    originY = centerY + (s.top + s.height / 2) * scale
  let data = '0.075 g\n'
  for (const g of s.glyphs) {
    if (!g.path) continue
    let x = 0,
      y = 0
    for (const { op, args } of commands(g.path)) {
      const a = args.map((v, i) => (i % 2 ? originY - (v + g.y) * scale : originX + (v + g.x) * scale))
      if (op === 'Z') {
        data += 'h\n'
        continue
      }
      if (op === 'Q') {
        const [qx, qy, x1, y1] = a
        data +=
          [(x + 2 * qx) / 3, (y + 2 * qy) / 3, (x1 + 2 * qx) / 3, (y1 + 2 * qy) / 3, x1, y1]
            .map(decimal)
            .join(' ') + ' c\n'
      } else data += a.map(decimal).join(' ') + ' ' + op.toLowerCase() + '\n'
      x = a.at(-2)!
      y = a.at(-1)!
    }
    data += 'f\n'
  }
  return data
}
function text(value: string, x: number, y: number, size: number, font = 'R', colour = '0.36 g') {
  return (
    colour + ' BT /' + font + ' ' + size + ' Tf ' + x + ' ' + y + ' Td ' + literal(value) + ' Tj ET\n'
  )
}
export function sheetPdf(sheet: Sheet, scenes: Scene[], captions?: string[]) {
  requireThat(
    scenes.length &&
      scenes.length <= 100 &&
      sheet.rows.length === scenes.length &&
      sheet.rows.every((row, i) => row.recipeId === scenes[i].recipeId),
    'INVALID_INPUT',
    'Load every design on the selected sheet before exporting.',
  )
  const pages = Math.ceil(scenes.length / 16)
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count ' +
      pages +
      ' /Kids [' +
      Array.from({ length: pages }, (_, i) => 7 + 2 * i + ' 0 R').join(' ') +
      '] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>',
    '<< /Title ' + unicode(sheet.brief.name + ' - LogoStub') + ' /Creator (LogoStub) >>',
  ]
  const count = String(scenes.length).padStart(2, '0')
  for (let page = 0; page < pages; page++) {
    const start = page * 16
    let body = '0.94 0.26 0.09 rg 28 553 5 15 re f\n'
    body += text('LogoStub', 41, 554, 15, 'B', '0.09 g')
    body += text('CONTACT SHEET     /     ' + count + ' DESIGNS', 189, 555, 9, 'M')
    body += text('SEED ' + sheet.brief.seed, 646, 555, 9, 'M')
    body += text(
      String(page + 1).padStart(2, '0') + ' / ' + String(pages).padStart(2, '0'),
      773,
      555,
      9,
      'M',
      '0.09 g',
    )
    body += text('SHEET ID   ' + sheet.id, 28, 21, 8, 'M')
    body += text('OUTLINED VECTOR', 740, 21, 8, 'M')
    for (const [j, s] of scenes.slice(start, start + 16).entries()) {
      const i = start + j,
        x = 28 + (j % 4) * 198,
        y = 422 - Math.floor(j / 4) * 126
      body += '0.85 G 0.5 w ' + x + ' ' + y + ' 192 120 re S\n'
      body += text(String(sheet.rows[i].number).padStart(2, '0'), x + 10, y + 104, 8, 'M')
      body += drawing(s, x + 96, y + 60, 154, 68)
      if (captions?.[i]) body += text(captions[i].slice(0, 40), x + 10, y + 10, 7)
    }
    objects.push(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /R 3 0 R /B 4 0 R /M 5 0 R >> >> /Contents ' +
        (8 + page * 2) +
        ' 0 R >>',
    )
    objects.push('<< /Length ' + body.length + ' >>\nstream\n' + body + 'endstream')
  }
  // Streams and strings above are ASCII, so byte and JS offsets agree.
  let out = '%PDF-1.4\n'
  const offsets = ['0000000000 65535 f \n']
  for (const [i, obj] of objects.entries()) {
    offsets.push(String(out.length).padStart(10, '0') + ' 00000 n \n')
    out += i + 1 + ' 0 obj\n' + obj + '\nendobj\n'
  }
  const xref = out.length
  out +=
    'xref\n0 ' +
    offsets.length +
    '\n' +
    offsets.join('') +
    'trailer\n<< /Size ' +
    offsets.length +
    ' /Root 1 0 R /Info 6 0 R >>\nstartxref\n' +
    xref +
    '\n%%EOF\n'
  return new TextEncoder().encode(out)
}
