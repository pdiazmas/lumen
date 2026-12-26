// Drizzle solo aplica una migración si su fecha es posterior a la última aplicada. Si dos ramas
// generan migraciones del mismo módulo y la más antigua se fusiona después, en las bases que ya
// existen no se aplicaría nunca y nadie avisaría: aquí falla antes de fusionar. Tampoco puede cambiar
// una que ya está en beta: quien la aplicó se queda con lo de antes, o no arranca (ACT-03).
import { execFileSync } from 'node:child_process';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: 'pipe' }).trim();

/** Lo ya publicado con lo que se compara. En el CI es el commit anterior, y tiene que estar. */
function publishedAt() {
  const { MIGRATIONS_BASE } = process.env;
  if (MIGRATIONS_BASE) return git('rev-parse', '--verify', MIGRATIONS_BASE);
  try {
    return git('merge-base', 'HEAD', 'origin/beta');
  } catch {
    console.warn('Sin origin/beta: no se comprueba si ha cambiado alguna migración publicada.');
    return null;
  }
}

const journals = globSync('{core,pillars}/**/drizzle/meta/_journal.json', {
  exclude: (path) => path.includes('node_modules'),
});
if (journals.length === 0) throw new Error('No hay diarios de migraciones: ¿carpeta equivocada?');

const base = publishedAt();
const published = base
  ? new Set(git('ls-tree', '-r', '--name-only', base, '--', 'core', 'pillars').split('\n'))
  : new Set();

const problems = [...published]
  .filter((path) => path.endsWith('/drizzle/meta/_journal.json') && !journals.includes(path))
  .map(
    (path) => `${dirname(dirname(path))}: sus migraciones ya están publicadas y han desaparecido`,
  );
for (const journal of journals) {
  const folder = dirname(dirname(journal));
  const { entries } = JSON.parse(readFileSync(journal, 'utf8'));
  entries.forEach(({ idx, when, tag }, position) => {
    if (idx !== position)
      problems.push(`${folder}: ${tag} lleva el número ${idx} y es la ${position}`);
    if (position > 0 && when <= entries[position - 1].when)
      problems.push(`${folder}: ${tag} tiene una fecha anterior a ${entries[position - 1].tag}`);
    if (!existsSync(join(folder, `${tag}.sql`))) problems.push(`${folder}: falta ${tag}.sql`);
  });
  if (!published.has(journal)) continue;
  JSON.parse(git('show', `${base}:${journal}`)).entries.forEach(({ when, tag }, position) => {
    const file = join(folder, `${tag}.sql`);
    const now = entries[position];
    if (now?.tag !== tag || now.when !== when || !existsSync(file))
      problems.push(`${folder}: ${tag} ya está publicada y ha cambiado de sitio, fecha o nombre`);
    else if (git('hash-object', file) !== git('rev-parse', `${base}:${file}`))
      problems.push(`${folder}: ${tag} ya está publicada y su SQL ha cambiado: haz una nueva`);
  });
}

if (problems.length) {
  console.error(`Migraciones mal puestas:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`Migraciones en orden en ${journals.length} módulos.`);
