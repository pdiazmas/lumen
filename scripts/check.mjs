// `pnpm check`: las mismas comprobaciones de la integración continua, en local y sin coste.
// Los análisis de seguridad usan Docker; si no está disponible, se avisa y se marcan como pendientes.
import { execSync, spawnSync } from 'node:child_process';

const versions = { gitleaks: '8.30.1', semgrep: '1.190.0', osv: '2.8.0' };
const steps = [
  ['Tokens del sistema de diseño', 'node packages/ui/scripts/generate.mjs --check'],
  ['Dependencias fijadas', 'pnpm deps:pinned'],
  ['Edición de la rama', 'pnpm edition:check'],
  ['Nombres de archivo válidos en macOS', 'pnpm case:check'],
  ['Sistema de diseño y accesibilidad', 'pnpm design:check'],
  ['Migraciones en orden', 'pnpm migrations:check'],
  ['Formato', 'pnpm format:check'],
  ['Lint', 'pnpm lint'],
  ['Pruebas de estas comprobaciones', 'pnpm test:scripts'],
  ['Código duplicado', 'pnpm duplicates'],
  ['Compilación', 'pnpm build'],
  ['Tipos', 'pnpm typecheck'],
  ['Contrato OpenAPI al día', 'pnpm openapi && git diff --exit-code docs/api'],
  ['Las apps repartidas entienden el contrato', 'pnpm api:check'],
  ['Pruebas', 'pnpm test --concurrency=2'],
  ['Tiempo de respuesta de la API', 'pnpm test:latency'],
  ['Pilares excluidos del binario', 'pnpm pillars:verify'],
];
const security = [
  [
    'gitleaks',
    `docker run --rm -v "${process.cwd()}:/repo" ghcr.io/gitleaks/gitleaks:v${versions.gitleaks} git /repo --redact --no-banner --exit-code 1`,
  ],
  [
    'Semgrep',
    `docker run --rm -v "${process.cwd()}:/src" -w /src semgrep/semgrep:${versions.semgrep} semgrep scan --metrics=off --error --severity ERROR --severity WARNING --config security/semgrep --config p/typescript --config p/nodejs --config p/secrets --config p/docker-compose`,
  ],
  [
    'osv-scanner',
    `docker run --rm -v "${process.cwd()}:/src" ghcr.io/google/osv-scanner:v${versions.osv} scan source --config /src/osv-scanner.toml --lockfile /src/pnpm-lock.yaml --lockfile /src/packages/crypto/rust/Cargo.lock`,
  ],
];

const hasDocker = spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0;
const results = [];
for (const [name, cmd] of [...steps, ...(hasDocker ? security : [])]) {
  console.log(`\n▶ ${name}`);
  try {
    execSync(cmd, { stdio: 'inherit' });
    results.push([name, 'ok']);
  } catch {
    results.push([name, 'FALLA']);
  }
}
if (!hasDocker) for (const [name] of security) results.push([name, 'pendiente (sin Docker)']);
console.log('\nResumen');
for (const [name, r] of results)
  console.log(`  ${r === 'ok' ? '✓' : r === 'FALLA' ? '✗' : '·'} ${name}: ${r}`);
console.log(
  '  · Solo en el CI: clippy, pruebas con PostgreSQL, arranque del servidor y de su imagen, Trivy.',
);
process.exit(results.some(([, r]) => r === 'FALLA') ? 1 : 0);
