import type { ConfirmationStart, Locale } from '@lumen/contracts';
import { accountApi } from '@/api/identity';
import { onSignOut } from '@/state/session';

/** Un código al que le queda menos que esto no da tiempo a escribirlo. */
const MARGIN_MS = 60_000;

/**
 * El último código enviado para confirmar la identidad. Vive fuera de la hoja: cerrarla y volver a
 * abrirla no manda otro, que solo hay unos pocos por hora (R8B-01).
 */
let last: { sent: ConfirmationStart; at: number } | null = null;

export const forgetCode = () => {
  last = null;
};
onSignOut(forgetCode);

export async function sendCode(language: Locale): Promise<ConfirmationStart> {
  const sent = await accountApi.startConfirmation(language);
  last = { sent, at: Date.now() };
  return sent;
}

/** El que aún vale, con lo que falta para poder pedir otro. */
export function codeInUse(): ConfirmationStart | null {
  if (!last || Date.parse(last.sent.expiresAt) - Date.now() < MARGIN_MS) return null;
  const passed = Math.floor((Date.now() - last.at) / 1000);
  const resendAfterSeconds = Math.max(0, last.sent.resendAfterSeconds - passed);
  return { ...last.sent, resendAfterSeconds };
}
