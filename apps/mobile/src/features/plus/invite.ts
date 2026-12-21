import { create } from 'zustand';
import { plusApi } from './api';

/** Dirección pública de la web de LUMEN, donde se abren los enlaces de invitación. */
const WEB_URL = process.env.EXPO_PUBLIC_WEB_URL ?? 'https://lumen.app';

export const inviteLink = (code: string) => `${WEB_URL}/i/${encodeURIComponent(code)}`;

/** Código de invitación con el que se abrió la app, hasta que la cuenta exista. Solo en memoria. */
export const usePendingInvite = create<{ code: string | null }>(() => ({ code: null }));

/** Tras el alta, dice quién te invitó. Si ya no vale (cuenta antigua, código propio), se olvida. */
export async function acceptPendingInvite() {
  const { code } = usePendingInvite.getState();
  if (!code) return;
  usePendingInvite.setState({ code: null });
  await plusApi.accept(code).catch(() => undefined);
}
