/**
 * PDF mínimo de texto, sin dependencias: páginas A4 con Helvetica normal y negrita, que todo lector
 * trae de serie. Basta para un CV y no mete una librería de documentos en el servidor.
 */
const PAGE = { width: 595, height: 842, margin: 56 };
const LINE_GAP = 1.35;

/** Anchos de Helvetica (milésimas de em) de los caracteres 32 a 126; el resto usa el de una letra. */
const WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667,
  611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
  667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500,
  222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const DEFAULT_WIDTH = 556;
const BOLD_FACTOR = 1.08;

/** Caracteres de fuera de Latin-1 que WinAnsi sí tiene. */
const WIN_ANSI: Record<string, number> = {
  '€': 0x80,
  '…': 0x85,
  '‘': 0x91,
  '’': 0x92,
  '“': 0x93,
  '”': 0x94,
  '–': 0x96,
  '—': 0x97,
};

export interface PdfLine {
  text: string;
  size: number;
  bold?: boolean;
  /** Espacio extra antes de la línea, en puntos. */
  gap?: number;
}

const byteOf = (char: string): number => {
  const code = char.codePointAt(0)!;
  if (code < 0x80 || (code >= 0xa0 && code <= 0xff)) return code;
  return WIN_ANSI[char] ?? 0x3f;
};

/** Cadena literal de PDF en WinAnsi: todo lo que no es ASCII imprimible va en octal. */
const literal = (text: string) =>
  `(${[...text]
    .map(byteOf)
    .map((byte) =>
      byte < 0x20 || byte > 0x7e || byte === 0x28 || byte === 0x29 || byte === 0x5c
        ? `\\${byte.toString(8).padStart(3, '0')}`
        : String.fromCharCode(byte),
    )
    .join('')})`;

const widthOf = (text: string, line: PdfLine) =>
  ([...text].reduce((sum, char) => sum + (WIDTHS[char.charCodeAt(0) - 32] ?? DEFAULT_WIDTH), 0) *
    line.size *
    (line.bold ? BOLD_FACTOR : 1)) /
  1000;

/** Parte una línea por palabras para que quepa entre los márgenes. */
function wrap(line: PdfLine): string[] {
  const max = PAGE.width - 2 * PAGE.margin;
  const rows: string[] = [];
  let current = '';
  for (const word of line.text.split(/\s+/).filter(Boolean)) {
    const next = current ? `${current} ${word}` : word;
    if (current && widthOf(next, line) > max) {
      rows.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  return current ? [...rows, current] : rows;
}

/** Reparte las líneas en páginas y devuelve el contenido de cada una. */
function paginate(lines: PdfLine[]): string[] {
  const pages: string[][] = [[]];
  let y = PAGE.height - PAGE.margin;
  for (const line of lines) {
    y -= line.gap ?? 0;
    for (const row of wrap(line)) {
      const step = line.size * LINE_GAP;
      if (y - step < PAGE.margin) {
        pages.push([]);
        y = PAGE.height - PAGE.margin;
      }
      y -= step;
      pages
        .at(-1)!
        .push(
          `BT /${line.bold ? 'F2' : 'F1'} ${line.size} Tf ${PAGE.margin} ${y.toFixed(1)} Td ${literal(row)} Tj ET`,
        );
    }
  }
  return pages.map((page) => page.join('\n'));
}

/** Monta el documento: catálogo, páginas, dos fuentes y un contenido por página. */
export function textPdf(lines: PdfLine[]): Uint8Array {
  const contents = paginate(lines);
  const font = (name: string) =>
    `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`;
  // 1 catálogo, 2 páginas, 3 y 4 fuentes; después, por página, su objeto y su contenido.
  const pageId = (i: number) => 5 + 2 * i;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${contents.length} /Kids [${contents.map((_, i) => `${pageId(i)} 0 R`).join(' ')}] >>`,
    font('Helvetica'),
    font('Helvetica-Bold'),
    ...contents.flatMap((content, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageId(i) + 1} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    ]),
  ];
  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = body.length;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  // Todo el documento es ASCII: un byte por carácter.
  return Uint8Array.from(body, (char) => char.charCodeAt(0));
}
