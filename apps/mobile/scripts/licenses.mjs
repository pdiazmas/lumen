// Lista de licencias de lo que va dentro de la app (CUM, legal/licencias).
// Uso: `pnpm licenses [mapa.map]`. Sin mapa, exporta la app de iOS para sacar el suyo.
// Junta: los paquetes de npm que acaban en el bundle (según el mapa de fuentes) o que se compilan
// como código nativo, las crates de Rust del núcleo criptográfico y las piezas nativas de scripts/licenses/native.json.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repo = resolve(app, '../..');
const out = join(app, 'src/features/legal/licenses.generated.json');
const NATIVE_MODULE = /\.podspec$|^expo-module\.config\.json$/;
const LICENSE_FILE = /^(licen[cs]e|copying|notice)/i;

function sourceMap() {
  if (process.argv[2]) return process.argv[2];
  const dir = mkdtempSync(join(tmpdir(), 'lumen-licencias-'));
  execFileSync(
    'npx',
    ['expo', 'export', '--platform', 'ios', '--source-maps', '--output-dir', dir],
    {
      cwd: app,
      stdio: 'inherit',
    },
  );
  const js = join(dir, '_expo/static/js/ios');
  return join(
    js,
    readdirSync(js).find((f) => f.endsWith('.map')),
  );
}

/** Mismo texto con otros espacios cuenta como el mismo: así se guarda una sola vez. */
const normalize = (text) =>
  text
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/**
 * Textos de licencia de una carpeta. Con dos licencias a elegir («MIT OR Apache-2.0») se elige MIT,
 * que es la más corta: basta con cumplir una.
 */
function licenseText(dir, license) {
  let files = readdirSync(dir)
    .filter((f) => LICENSE_FILE.test(f))
    .sort();
  const mit = files.filter((f) => /mit/i.test(f));
  if (/\bOR\b/.test(license) && /\bMIT\b/.test(license) && mit.length) files = mit;
  return files.map((f) => normalize(readFileSync(join(dir, f), 'utf8'))).join('\n\n') || null;
}

const chosen = (license, dir) =>
  /\bOR\b/.test(license) && readdirSync(dir).some((f) => LICENSE_FILE.test(f) && /mit/i.test(f))
    ? 'MIT'
    : license;

/** Repositorio sin la carpeta: los paquetes de un mismo monorepo comparten licencia. */
const repoKey = (pkg) => {
  const url = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
  return (
    url
      ?.replace(/^git\+|\.git$|^git\+ssh:\/\/git@|^ssh:\/\/git@/g, '')
      .replace(/^github\.com/, 'https://github.com') ?? null
  );
};

/** Sin archivo de licencia: plantilla de la licencia con el autor como titular, si hay plantilla. */
function template(license, author) {
  const file = join(app, 'scripts/licenses', `${license}.txt`);
  if (!existsSync(file)) return null;
  const holder = typeof author === 'string' ? author : author?.name;
  const body = normalize(readFileSync(file, 'utf8'));
  return license === 'MIT' && holder
    ? `Copyright (c) ${holder.replace(/ <.*>/, '')}\n\n${body}`
    : body;
}

function npmPackages(map) {
  const dirs = new Set();
  for (const source of JSON.parse(readFileSync(map, 'utf8')).sources) {
    const at = source.lastIndexOf('node_modules/');
    if (at < 0) continue;
    const parts = source.slice(at + 'node_modules/'.length).split('/');
    const name = parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0];
    // Las rutas del mapa son relativas a la raíz del repositorio, con «/» delante.
    dirs.add(resolve(repo, `.${source.slice(0, at)}`, 'node_modules', name));
  }
  // Las que solo aportan código nativo no salen en el mapa, pero se compilan dentro de la app.
  const { dependencies } = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'));
  for (const name of Object.keys(dependencies)) {
    const dir = [app, repo].map((at) => join(at, 'node_modules', name)).find(existsSync);
    if (dir && readdirSync(dir).some((f) => NATIVE_MODULE.test(f))) dirs.add(dir);
  }
  const found = [...dirs].flatMap((dir) => {
    if (!existsSync(join(dir, 'package.json'))) return [];
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    if (pkg.name.startsWith('@lumen/')) return [];
    const license = pkg.license ?? '';
    return [
      { pkg, name: pkg.name, version: pkg.version, license, text: licenseText(dir, license) },
    ];
  });
  const byRepo = new Map(found.filter((p) => p.text).map((p) => [repoKey(p.pkg), p.text]));
  return found.map(({ pkg, ...p }) => ({
    ...p,
    text: p.text ?? byRepo.get(repoKey(pkg)) ?? template(p.license, pkg.author),
  }));
}

function rustCrates() {
  const cwd = join(repo, 'packages/crypto/rust');
  const tree = execFileSync('cargo', ['tree', '-e', 'normal', '--prefix', 'none', '-f', '{p}'], {
    cwd,
  })
    .toString()
    .split('\n')
    .map((l) => l.replace(' (*)', '').trim().split(' '))
    .filter(([name, version]) => name && version);
  const wanted = new Set(tree.map(([n, v]) => `${n}@${v.slice(1)}`));
  const meta = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1'], { cwd }));
  return meta.packages
    .filter((p) => wanted.has(`${p.name}@${p.version}`) && p.source)
    .map((p) => {
      const dir = dirname(p.manifest_path);
      const license = p.license ?? '';
      return {
        name: p.name,
        version: p.version,
        license: chosen(license, dir),
        text: licenseText(dir, license) ?? template(license, p.authors?.[0]),
      };
    });
}

function nativeExtras() {
  const dir = join(app, 'scripts/licenses');
  return JSON.parse(readFileSync(join(dir, 'native.json'), 'utf8')).map(({ file, ...rest }) => ({
    ...rest,
    text: normalize(readFileSync(join(dir, file), 'utf8')),
  }));
}

const all = [...npmPackages(sourceMap()), ...rustCrates(), ...nativeExtras()];
const unique = [...new Map(all.map((p) => [`${p.name}@${p.version}`, p])).values()].sort((a, b) =>
  a.name.localeCompare(b.name),
);
// Casi todas repiten los mismos párrafos y solo cambia el titular: cada uno se guarda una vez. Dos
// que solo se diferencian en dónde cortan las líneas son el mismo.
const paragraphs = [];
const index = new Map();
const packages = unique.map(({ text, ...p }) => {
  const body = text ?? `${p.license}. El paquete no incluye el texto de la licencia.`;
  const ids = body.split('\n\n').map((paragraph) => {
    const key = paragraph.replace(/\s+/g, ' ');
    if (!index.has(key)) index.set(key, paragraphs.push(paragraph) - 1);
    return index.get(key);
  });
  return { ...p, text: ids };
});
writeFileSync(out, `${JSON.stringify({ paragraphs, packages })}\n`);
console.log(`${packages.length} paquetes, ${paragraphs.length} párrafos distintos → ${out}`);
