import type { Comida } from '@lumen/comida';
import type { Tienda } from '@lumen/tienda';
import type { Wallet } from '@lumen/wallet';
import { reconcile } from './reconcile';

const GOOD = { sumCents: 0, overdrawn: 0, merchantCents: 5_000 };
const ledger = (...reads: (typeof GOOD)[]) => {
  const audit = jest.fn(async () => reads.shift() ?? GOOD);
  return { audit, wallet: { ledger: { audit } } as unknown as Wallet };
};
const comida = { settlements: { heldCents: async () => 3_000 } } as unknown as Comida;
const tienda = { orders: { heldCents: async () => 2_000 } } as unknown as Tienda;

describe('conciliación del dinero (R4A-07)', () => {
  test('cuadra cuando el libro suma cero y hay lo que se debe, con o sin los otros pilares', async () => {
    const { audit, wallet } = ledger();
    await reconcile(wallet, comida, tienda);
    await reconcile(wallet);
    expect(audit).toHaveBeenCalledTimes(2);
  });

  test('un pago en marcha entre dos lecturas no salta: se vuelve a mirar', async () => {
    const { audit, wallet } = ledger({ ...GOOD, merchantCents: 4_000 });
    await reconcile(wallet, comida, tienda);
    expect(audit).toHaveBeenCalledTimes(2);
  });

  test.each([
    ['falta dinero de los comercios', { ...GOOD, merchantCents: 4_999 }],
    ['el libro no suma cero', { ...GOOD, sumCents: 1 }],
    ['alguien está en negativo', { ...GOOD, overdrawn: 1 }],
  ])('si %s de verdad, la tarea falla', async (_, bad) => {
    const { wallet } = ledger(bad, bad, bad);
    await expect(reconcile(wallet, comida, tienda)).rejects.toThrow('El dinero no cuadra');
  });
});
