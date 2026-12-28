// Compila el núcleo en Rust a WebAssembly para Node (wasm/node). Hace falta Rust con el destino
// wasm32-unknown-unknown y wasm-bindgen-cli de la misma versión que la dependencia wasm-bindgen.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// La imagen del servidor no usa el motor de mensajería: allí se compila sin núcleo en WebAssembly.
if (process.env.LUMEN_CRYPTO_WASM === 'skip') process.exit(0);

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const rust = join(root, 'rust');
const run = (cmd, args) => execFileSync(cmd, args, { cwd: rust, stdio: 'inherit' });

const wanted = readFileSync(join(rust, 'Cargo.toml'), 'utf8').match(
  /wasm-bindgen = \{ version = "=([\d.]+)"/,
)[1];
const installed = execFileSync('wasm-bindgen', ['--version'], { encoding: 'utf8' })
  .trim()
  .split(' ')[1];
if (installed !== wanted) {
  console.error(
    `Hace falta wasm-bindgen-cli ${wanted} (hay ${installed}): cargo install wasm-bindgen-cli --version ${wanted} --locked`,
  );
  process.exit(1);
}

run('cargo', [
  'build',
  '--release',
  '--locked',
  '--target',
  'wasm32-unknown-unknown',
  '--features',
  'wasm',
]);
run('wasm-bindgen', [
  '--target',
  'nodejs',
  '--out-dir',
  join(root, 'wasm', 'node'),
  join(rust, 'target', 'wasm32-unknown-unknown', 'release', 'lumen_crypto.wasm'),
]);
