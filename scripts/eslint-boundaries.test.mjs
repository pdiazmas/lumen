import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ESLint } from 'eslint';

const eslint = new ESLint();
/** Importa `from` en `filePath` y cuenta los avisos de fronteras. */
async function warnings(from, filePath) {
  const [result] = await eslint.lintText(`import { a } from '${from}';\nexport const b = a;\n`, {
    filePath,
  });
  return result.messages.filter(({ ruleId }) => ruleId === 'no-restricted-imports').length;
}

const CROSSINGS = [
  ['@lumen/citas', 'pillars/social/src/x.ts'],
  ['@lumen/citas/testing', 'pillars/social/src/x.ts'],
  ['../../citas/src/index', 'pillars/social/src/x.ts'],
  ['../banco/api', 'apps/mobile/src/pillars/social/x.ts'],
  ['@/pillars/banco/api', 'apps/mobile/src/pillars/social/x.ts'],
  ['@lumen/citas', 'core/services/moderation/src/x.ts'],
  ['libsodium-wrappers', 'core/services/moderation/src/x.ts'],
  ['libsodium-wrappers', 'pillars/social/src/x.ts'],
];
const ALLOWED = [
  ['@lumen/contracts', 'pillars/social/src/x.ts'],
  ['@lumen/social/testing', 'pillars/social/src/x.ts'],
  ['./citas', 'pillars/social/src/x.ts'],
  ['@lumen/citas', 'apps/server/src/citas/x.ts'],
];
for (const [from, file] of CROSSINGS)
  test(`${file} no puede importar ${from}`, async () =>
    assert.equal(await warnings(from, file), 1));
for (const [from, file] of ALLOWED)
  test(`${file} puede importar ${from}`, async () => assert.equal(await warnings(from, file), 0));
