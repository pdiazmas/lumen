// Cada rama lleva su edición en packages/contracts/src/edition.json (sección 12 de AGENTS.md): alpha y
// beta, la app completa; test y main, la pública (`public`, igual en las cuatro). En un PR se mira la rama a la
// que va.
import { readFileSync } from 'node:fs';

const edition = JSON.parse(readFileSync('packages/contracts/src/edition.json', 'utf8'));
const { pillars } = edition;
const EDITIONS = { main: edition.public, test: edition.public, alpha: 'all', beta: 'all' };
const branch = process.env.GITHUB_BASE_REF || process.env.GITHUB_REF_NAME;
const expected = EDITIONS[branch];

if (expected ? pillars !== expected : !Object.values(EDITIONS).includes(pillars)) {
  console.error(`La edición de ${branch ?? 'esta rama'} no puede ser «${pillars}».`);
  process.exit(1);
}
console.log(`Edición: ${pillars}.`);
