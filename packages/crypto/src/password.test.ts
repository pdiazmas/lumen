import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { hashPassword, initCrypto } from './index';
import { hashServerPassword, isOutdated, verifyServerPassword } from './password';

before(() => initCrypto());

test('las contraseñas ya guardadas con libsodium siguen valiendo', async () => {
  const stored = hashPassword('lleida-2026-segura');
  assert.equal(await verifyServerPassword(stored, 'lleida-2026-segura'), true);
  assert.equal(await verifyServerPassword(stored, 'otra-contraseña-1'), false);
  assert.equal(isOutdated(stored), true);
});

test('una nueva se guarda con los parámetros de hoy, sin parar a los demás', async () => {
  let beats = 0;
  const timer = setInterval(() => (beats += 1), 5);
  const stored = await hashServerPassword('castillo-gardeny-1');
  clearInterval(timer);
  assert.ok(beats > 2);
  assert.match(stored, /^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
  assert.equal(isOutdated(stored), false);
  assert.equal(await verifyServerPassword(stored, 'castillo-gardeny-1'), true);
  assert.equal(await verifyServerPassword(stored, 'castillo-gardeny-2'), false);
  assert.equal(await verifyServerPassword('basura', 'x'), false);
});
