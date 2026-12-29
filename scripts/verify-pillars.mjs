// Comprueba que el binario compilado de la edición pública no contiene el código
// de los demás pilares (TRV-18, sección 12 de AGENTS.md) y que el código y los recursos de la app
// caben en su presupuesto de tamaño (NFR-17). Exporta la app para web e iOS.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PUBLIC = JSON.parse(readFileSync('packages/contracts/src/edition.json', 'utf8')).public.split(
  ',',
);
const ALL = ['social', 'banco', 'trabajo', 'citas', 'comida', 'tienda'];
const platforms = (process.env.VERIFY_PLATFORMS ?? 'web,ios').split(',');
const MB = 1024 * 1024;
/**
 * NFR-17 pide una descarga de menos de 60 MB. El JavaScript y los recursos tienen 12 MB; el resto
 * es para la parte nativa (React Native, Hermes, el núcleo criptográfico y WebRTC), que se mide al compilar en Mac.
 */
const BUDGET_BYTES = { ios: 12 * MB, web: 12 * MB };

function files(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

let failed = false;
for (const platform of platforms) {
  const out = mkdtempSync(join(tmpdir(), `lumen-${platform}-`));
  execFileSync('npx', ['expo', 'export', '--platform', platform, '--output-dir', out], {
    cwd: 'apps/mobile',
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, LUMEN_PILLARS: PUBLIC.join(','), CI: '1', EXPO_NO_TELEMETRY: '1' },
  });
  const found = new Set();
  const bytes = files(out).reduce((total, f) => total + statSync(f).size, 0);
  console.log(`${platform}: ${(bytes / MB).toFixed(1)} MB de código y recursos`);
  if (bytes > BUDGET_BYTES[platform]) {
    console.error(`${platform}: supera el presupuesto de ${BUDGET_BYTES[platform] / MB} MB`);
    failed = true;
  }
  for (const f of files(out)) {
    if (!/\.(js|hbc)$/.test(f)) continue;
    const text = readFileSync(f, 'latin1');
    // La marca de cada pilar o una llamada a sus rutas: también cuenta código fuera de su carpeta.
    for (const p of ALL)
      if (text.includes(`lumen-pillar-module:${p}`) || text.includes(`/v1/${p}`)) found.add(p);
  }
  const leaked = [...found].filter((p) => !PUBLIC.includes(p));
  const missing = PUBLIC.filter((p) => !found.has(p));
  console.log(
    `${platform}: pilares en el binario → ${[...found].sort().join(', ') || '(ninguno)'}`,
  );
  if (leaked.length || missing.length) {
    console.error(`${platform}: sobran [${leaked.join(', ')}], faltan [${missing.join(', ')}]`);
    failed = true;
  }
}
process.exit(failed ? 1 : 0);
