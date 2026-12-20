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
  siguiente: '<svg><path d="M9 5l7 7-7 7"/></svg>',
  luna: '<svg><path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/></svg>',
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
