// Drizzle solo aplica una migración si su fecha es posterior a la última aplicada. Si dos ramas
// generan migraciones del mismo módulo y la más antigua se fusiona después, en las bases que ya
// existen no se aplicaría nunca y nadie avisaría: aquí falla antes de fusionar.
import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const journals = globSync('{core,pillars}/**/drizzle/meta/_journal.json', {
  exclude: (path) => path.includes('node_modules'),
});
if (journals.length === 0) throw new Error('No hay diarios de migraciones: ¿carpeta equivocada?');

const problems = [];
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
}

if (problems.length) {
  console.error(`Migraciones fuera de orden:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`Migraciones en orden en ${journals.length} módulos.`);
