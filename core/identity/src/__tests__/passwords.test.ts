import { hashPassword as sodiumHash, initCrypto } from '@lumen/crypto';
import { hashPassword, verifyPassword } from '../passwords';

const PASSWORD = 'castillo-gardeny-1';

test('la huella vale para su contraseña y para ninguna otra', async () => {
  const stored = await hashPassword(PASSWORD);
  expect(await verifyPassword(stored, PASSWORD)).toBe(true);
  expect(await verifyPassword(stored, 'castillo-gardeny-2')).toBe(false);
  expect(await hashPassword(PASSWORD)).not.toBe(stored);
});

test('las huellas guardadas con libsodium siguen valiendo', async () => {
  await initCrypto();
  const stored = sodiumHash(PASSWORD);
  expect(await verifyPassword(stored, PASSWORD)).toBe(true);
  expect(await verifyPassword(stored, 'otra')).toBe(false);
});

test.each(['', 'nada', '$argon2id$v=19$m=99999999,t=3,p=1$c2FsdHNhbHQ$dGFndGFn'])(
  'una huella estropeada «%s» no vale ni cuesta memoria',
  async (stored) => expect(await verifyPassword(stored, PASSWORD)).toBe(false),
);

test('con la cola llena se pide que se repita, en vez de quedarse sin memoria', async () => {
  const results = await Promise.allSettled(Array.from({ length: 22 }, () => hashPassword('x')));
  const failed = results.filter((r) => r.status === 'rejected');
  expect(failed).toHaveLength(2);
  expect(failed[0]).toMatchObject({ reason: { code: 'RATE_LIMITED' } });
});
