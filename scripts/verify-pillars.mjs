// Comprueba que el binario compilado con LUMEN_PILLARS=social,citas no contiene el código
// de los demás pilares (TRV-18, sección 12 de AGENTS.md). Exporta la app para web e iOS.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PUBLIC = ['social', 'citas'];
const ALL = ['social', 'banco', 'trabajo', 'citas', 'comida'];
const platforms = (process.env.VERIFY_PLATFORMS ?? 'web,ios').split(',');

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
  for (const f of files(out)) {
    if (!/\.(js|hbc)$/.test(f)) continue;
    const text = readFileSync(f, 'latin1');
    for (const p of ALL) if (text.includes(`lumen-pillar-module:${p}`)) found.add(p);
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
