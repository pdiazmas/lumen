// Archivos o módulos que solo se diferencian en mayúsculas (`Invite.tsx` e `invite.ts`): en macOS
// e iOS el sistema de archivos no las distingue y un import sin extensión puede cargar el archivo
// equivocado (encontrado al compilar en un Mac).
import { execFileSync } from 'node:child_process';

const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean);
const stem = (file) => file.replace(/\.(?:[cm]?[jt]sx?|json)$/, '');
const byLower = Map.groupBy(files, (file) => stem(file).toLowerCase());
const clashes = [...byLower.values()].filter((group) => new Set(group.map(stem)).size > 1);

for (const group of clashes) console.error(`Mismo nombre salvo mayúsculas: ${group.join(' y ')}`);
if (clashes.length > 0) process.exit(1);
console.log(`Nombres de archivo sin choques de mayúsculas (${files.length} archivos).`);
