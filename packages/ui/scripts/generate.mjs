// Genera los tokens y los iconos de LUMEN a partir de design/tokens.json y design/recursos.json.
// Uso: node scripts/generate.mjs  (también se ejecuta con --check en CI para detectar desajustes).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tokens = JSON.parse(readFileSync(join(root, 'design/tokens.json'), 'utf8'));
const recursos = JSON.parse(readFileSync(join(root, 'design/recursos.json'), 'utf8'));
const check = process.argv.includes('--check');

const camel = (s) => s.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
const px = (v) => Number(String(v).replace('px', ''));

function resolveColors(theme) {
  const raw = Object.fromEntries(tokens.color.tokens.map((t) => [t.name, t.value[theme]]));
  const out = {};
  for (const [name, value] of Object.entries(raw)) {
    let v = value;
    while (typeof v === 'string' && v.startsWith('{')) v = raw[v.slice(1, -1)];
    out[camel(name)] = v;
  }
  return out;
}

const typography = {};
for (const group of tokens.type.groups) {
  for (const s of group.styles) {
    const family = (s.family ?? group.family) === 'mono' ? 'mono' : 'sans';
    const t = {
      family,
      fontSize: px(s.fontSize),
      lineHeight: px(s.lineHeight),
      fontWeight: String(s.fontWeight),
    };
    if (s.letterSpacing) t.letterSpacingEm = Number(String(s.letterSpacing).replace('em', ''));
    if (group.name === 'Cifras') t.tabular = true;
    typography[camel(s.name)] = t;
  }
}

const scale = (list, prefix) =>
  Object.fromEntries(list.map((t) => [camel(t.name.replace(prefix, '')), px(t.value)]));

const data = {
  colors: { dark: resolveColors('dark'), light: resolveColors('light') },
  typography,
  space: scale(tokens.spacing.tokens, 'space-'),
  radius: scale(tokens.radius.tokens, 'radius-'),
  size: scale(tokens.size.tokens, 'size-'),
  shadowSheet: Object.fromEntries(
    ['dark', 'light'].map((th) => [th, tokens.shadow.tokens[0].value[th]]),
  ),
  fonts: tokens.type.fonts.map((f) => ({ family: f.family, weight: f.weight })),
};

// Iconos: se guardan como lista de elementos SVG para dibujarlos con react-native-svg.
const parseSvg = (svg) => {
  const inner = svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
  const els = [];
  const re = /<(path|circle|rect|line|polyline|polygon|ellipse)\s([^>]*?)\/?>/g;
  let m;
  while ((m = re.exec(inner))) {
    const attrs = {};
    for (const a of m[2].matchAll(/([a-zA-Z-]+)="([^"]*)"/g)) attrs[camel(a[1])] = a[2];
    delete attrs.stroke;
    els.push({ type: m[1], attrs });
  }
  return els;
};
// Iconos que usan las pantallas de claude/PANTALLAS.md y no están en recursos.json.
const extra = {
  descargar: '<svg><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/></svg>',
  tienda: '<svg><path d="M5.5 8h13l1 11.5h-15zM8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>',
  movil: '<svg><rect x="7" y="3.5" width="10" height="17" rx="2"/><path d="M11 17.5h2"/></svg>',
  ordenador:
    '<svg><rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M9 19.5h6M12 16v3.5"/></svg>',
  siguiente: '<svg><path d="M9 5l7 7-7 7"/></svg>',
  luna: '<svg><path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/></svg>',
  sol: '<svg><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/></svg>',
  altavoz:
    '<svg><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15 9.5a3.5 3.5 0 0 1 0 5M17.5 7a7 7 0 0 1 0 10"/></svg>',
  microfono:
    '<svg><rect x="9" y="3.5" width="6" height="10" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/></svg>',
  responder: '<svg><path d="M8 8h7a4.5 4.5 0 0 1 0 9H7M8 8l3-3M8 8l3 3"/></svg>',
  copiar:
    '<svg><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
  editar: '<svg><path d="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3"/></svg>',
  papelera: '<svg><path d="M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7M10 11v5M14 11v5"/></svg>',
  galeria:
    '<svg><rect x="4" y="5" width="16" height="14" rx="2.5"/><path d="m4 16 4.5-4.5 4 4 2.5-2.5 5 5"/><circle cx="9" cy="9.5" r="1.3"/></svg>',
  camara:
    '<svg><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7H8l1.5-2h5L16 7h2.5A1.5 1.5 0 0 1 20 8.5v9A1.5 1.5 0 0 1 18.5 19h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="13" r="3.2"/></svg>',
  documento:
    '<svg><path d="M7 3.5h7l4 4V19a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 19V5a1.5 1.5 0 0 1 1-1.5zM14 3.5V8h4M9 12.5h6M9 16h6"/></svg>',
  reproducir: '<svg><path d="M8 5.5v13l11-6.5z"/></svg>',
  pausa: '<svg><path d="M8.5 5.5v13M15.5 5.5v13"/></svg>',
  encuesta: '<svg><path d="M5 20V11M12 20V4M19 20v-6"/></svg>',
  telefono:
    '<svg><path d="M6.5 4h3l1.5 4-2 1.5a10 10 0 0 0 5.5 5.5l1.5-2 4 1.5v3a2 2 0 0 1-2 2A15 15 0 0 1 4.5 6a2 2 0 0 1 2-2z"/></svg>',
  video:
    '<svg><rect x="3.5" y="6.5" width="12" height="11" rx="2"/><path d="m15.5 10.5 5-3v9l-5-3"/></svg>',
  colgar:
    '<svg><path d="M3.5 14.5c4.5-4.5 12.5-4.5 17 0l-2 2.5-3.5-1.5v-2.5a9 9 0 0 0-6 0v2.5L5.5 17z"/></svg>',
  silencio:
    '<svg><rect x="9" y="3.5" width="6" height="10" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5M4 4l16 16"/></svg>',
  enlace:
    '<svg><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
  girar:
    '<svg><path d="M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5"/></svg>',
  mas: '<svg><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>',
  compartir: '<svg><path d="M12 15V4M8 8l4-4 4 4M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7"/></svg>',
  'me-gusta':
    '<svg><path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.3 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/></svg>',
  guardar: '<svg><path d="M6.5 4h11v16L12 16l-5.5 4z"/></svg>',
  menos: '<svg><path d="M5 12h14"/></svg>',
  hucha:
    '<svg><path d="M5 11a6.5 5.5 0 0 1 13 .5l2 1v3l-2 .5a6.5 5.5 0 0 1-2 2V20h-3v-1.5h-2V20H8v-2.2a5.5 5.5 0 0 1-3-4.3H3.5V11z"/><path d="M10 8.5h3.5"/></svg>',
  reloj: '<svg><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  recibo:
    '<svg><path d="M6.5 3.5h11v17l-2.75-1.5L12 20.5 9.25 19 6.5 20.5z"/><path d="M9.5 8h5M9.5 12h5"/></svg>',
  estrella:
    '<svg><path d="M12 4l2.4 5 5.4.7-4 3.7 1 5.4L12 16.2 7.2 18.8l1-5.4-4-3.7 5.4-.7z"/></svg>',
};
const icons = Object.fromEntries(
  Object.entries({ ...recursos.iconos, ...extra }).map(([k, v]) => [k, parseSvg(v)]),
);
const logo = recursos.logos['lumen-logo.svg'];
const logoView = /viewBox="([^"]+)"/.exec(logo)[1];
const logoPaths = [...logo.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
const dot = /<circle cx="([^"]+)" cy="([^"]+)" r="([^"]+)"/.exec(logo);

const header = '// Archivo generado por scripts/generate.mjs. No editar a mano.\n';
const files = {
  'src/tokens.generated.ts': `${header}export const tokenData = ${JSON.stringify(data, null, 2)} as const;\n`,
  'src/icons.generated.ts': `${header}export const iconData = ${JSON.stringify(icons, null, 2)} as const;\n\nexport const logoData = ${JSON.stringify(
    { viewBox: logoView, paths: logoPaths, dot: { cx: +dot[1], cy: +dot[2], r: +dot[3] } },
    null,
    2,
  )} as const;\n`,
};

let stale = false;
for (const [rel, content] of Object.entries(files)) {
  const file = join(root, rel);
  let current = '';
  try {
    current = readFileSync(file, 'utf8');
  } catch {
    // El archivo aún no existe: se crea abajo.
  }
  if (current !== content) {
    if (check) {
      console.error(`Desactualizado: ${rel}. Ejecuta node scripts/generate.mjs`);
      stale = true;
    } else writeFileSync(file, content);
  }
}
if (stale) process.exit(1);
