import type { Identity } from '@lumen/identity';
import type { Wallet } from '@lumen/wallet';

/** Lo que varios pilares ven del Núcleo, para que ninguno lo tome del arranque de otro. */

/** Si la persona es adulta y tiene la identidad verificada (NUC-06). */
export const isVerified = (identity: Identity) => async (accountId: string) => {
  const [profile] = await identity.directory.profiles([accountId]);
  return profile?.verified ?? false;
};

/** La Cartera vista por quien vende: solo cobrar, devolver y liquidar (reglas de Banco). */
export const merchantPort = ({ merchants }: Wallet) => ({
  charge: merchants.charge.bind(merchants),
  refund: merchants.refund.bind(merchants),
  findCharge: merchants.findCharge.bind(merchants),
  payout: merchants.payout.bind(merchants),
});
