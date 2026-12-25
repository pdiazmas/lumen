import type { ComidaContext } from '@lumen/comida';
import type { Identity } from '@lumen/identity';
import type { MerchantOrigin, Wallet } from '@lumen/wallet';

/** Lo que varios pilares ven del Núcleo, para que ninguno lo tome del arranque de otro. */

/** Si la persona es adulta y tiene la identidad verificada (NUC-06). */
export const isVerified = (identity: Identity) => async (accountId: string) => {
  const [profile] = await identity.directory.profiles([accountId]);
  return profile?.verified ?? false;
};

/**
 * La Cartera vista por quien vende: solo cobrar, devolver y liquidar (reglas de Banco). Cada cobro
 * queda a nombre de su pilar: la clave de uno no vale como pagada en otro.
 */
export const merchantPort = (
  { merchants }: Wallet,
  origin: MerchantOrigin,
): ComidaContext['wallet'] => ({
  charge: (accountId, charge) => merchants.charge(accountId, charge, origin),
  refund: (accountId, refund) => merchants.refund(accountId, refund),
  findCharge: (accountId, key) => merchants.findCharge(accountId, key, origin),
  payout: (accountId, payout) => merchants.payout(accountId, payout),
});
