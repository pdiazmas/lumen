/** La app se cierra tras un corte: repetir lo mismo al abrirla no lo hace dos veces (BAN-09). */
import { createHash } from 'node:crypto';
import * as SecureStore from 'expo-secure-store';
import { useMoneyAction } from '@/purchases/useMoneyAction';
import { useSession } from '@/state/session';
import { ApiError } from '@/api/client';
import { act, renderHook } from '@/testing/render';
import { signedIn } from '@/testing/router';

const STORE = 'lumen.banco.unanswered';
const PAYMENT = { to: 'laia', amountCents: 1100 };
const KEY = '01900000-0000-7000-8000-0000000004a1';
const MINUTE = 60_000;

const printOf = (operation: object) =>
  createHash('sha256')
    .update(JSON.stringify([useSession.getState().account?.id, 'pago', operation]))
    .digest('hex');
const saved = async () => JSON.parse((await SecureStore.getItemAsync(STORE)) ?? '[]');

beforeEach(signedIn);

test('la clave guardada antes del cierre se repite; una caducada, no', async () => {
  const old = { ...PAYMENT, amountCents: 500 };
  // Lo que dejó la app en el llavero la última vez.
  await SecureStore.setItemAsync(
    STORE,
    JSON.stringify([
      [printOf(PAYMENT), { key: KEY, at: Date.now() - 5 * MINUTE }],
      [printOf(old), { key: KEY, at: Date.now() - 61 * MINUTE }],
    ]),
  );
  const send = jest.fn(async (_operation: typeof PAYMENT, _key: string) => undefined);
  const { result } = await renderHook(() => useMoneyAction('pago', send));
  await act(async () => result.current.run(PAYMENT));
  await act(async () => result.current.run(old));
  expect(send.mock.calls[0]![1]).toBe(KEY);
  expect(send.mock.calls[1]![1]).not.toBe(KEY);
  // Ya se sabe cómo acabaron: no queda nada guardado.
  expect(await saved()).toEqual([]);
});

test('en una compra, un «ha cambiado» olvida la clave aunque viniera de un corte', async () => {
  const keys: string[] = [];
  const codes = ['NETWORK', 'CONFLICT', 'NETWORK'] as const;
  const send = async (_operation: typeof PAYMENT, key: string) => {
    keys.push(key);
    const code = codes[keys.length - 1]!;
    throw new ApiError(code, '', code === 'CONFLICT' ? 409 : 0);
  };
  const look = jest.fn(async () => undefined);
  const { result } = await renderHook(() => useMoneyAction('compra', send, undefined, look));
  for (const _ of codes) await act(async () => result.current.run(PAYMENT));
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[0]);
  expect(look).toHaveBeenCalledTimes(1);
  await act(async () => useSession.getState().signOut());
});

test('se guarda antes de enviar, sin decir a quién ni cuánto, y se borra al salir', async () => {
  let before: unknown;
  const send = jest.fn(async (_operation: typeof PAYMENT, key: string) => {
    before = [[printOf(PAYMENT), { key, at: expect.any(Number) }]];
    expect(await saved()).toEqual(before);
    throw new ApiError('NETWORK', 'sin respuesta');
  });
  const { result } = await renderHook(() => useMoneyAction('pago', send));
  await act(async () => result.current.run(PAYMENT));
  expect(result.current.errorCode).toBe('NETWORK');
  expect(await saved()).toEqual(before);
  await act(async () => useSession.getState().signOut());
  expect(await SecureStore.getItemAsync(STORE)).toBeNull();
});
