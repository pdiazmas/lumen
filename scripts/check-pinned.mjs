// SEC-04: toda dependencia va fijada a una versión exacta. Falla si algún package.json del
// repositorio usa rangos (^, ~, *, >, <, x) en vez de una versión o un paquete del propio repositorio.
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const EXACT = /^\d+\.\d+\.\d+(-[\w.]+)?$/;
const manifests = execSync('git ls-files "package.json" "**/package.json"', { encoding: 'utf8' })
  .split('\n')
  .filter(Boolean);
const loose = manifests.flatMap((file) => {
  const pkg = JSON.parse(readFileSync(file, 'utf8'));
  return ['dependencies', 'devDependencies', 'optionalDependencies']
    .flatMap((section) => Object.entries(pkg[section] ?? {}))
    .filter(([, version]) => !version.startsWith('workspace:') && !EXACT.test(version))
    .map(([name, version]) => `${file}: ${name}@${version}`);
});
// Las versiones que se imponen a dependencias de otros, también exactas.
const [, overrides = ''] =
  /^overrides:\n((?: .*\n?)*)/m.exec(readFileSync('pnpm-workspace.yaml', 'utf8')) ?? [];
for (const [, name, version] of overrides.matchAll(/^ +(\S.*): '?([^'\n]+)'?$/gm))
  if (!EXACT.test(version)) loose.push(`pnpm-workspace.yaml: ${name}@${version}`);
if (loose.length > 0) {
  console.error(`Dependencias sin fijar (SEC-04):\n${loose.join('\n')}`);
  process.exit(1);
}
console.log(`Dependencias fijadas en ${manifests.length} package.json.`);
