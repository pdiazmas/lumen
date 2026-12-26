import { startRegistration } from '@simplewebauthn/browser';
import { createPasskey } from '@/api/passkeys';

jest.mock('@simplewebauthn/browser', () => ({ startRegistration: jest.fn() }));

const failing = (name: string) =>
  jest.mocked(startRegistration).mockRejectedValueOnce(Object.assign(new Error('x'), { name }));

test.each([
  ['NotAllowedError', 'auth.passkeyCancelled'],
  ['InvalidStateError', 'auth.passkeyAlready'],
])('%s del navegador tiene su explicación', async (name, key) => {
  failing(name);
  await expect(createPasskey({})).rejects.toMatchObject({ name: 'ActionError', key });
});

test('otro fallo pasa tal cual', async () => {
  failing('TypeError');
  await expect(createPasskey({})).rejects.toMatchObject({ name: 'TypeError' });
});
