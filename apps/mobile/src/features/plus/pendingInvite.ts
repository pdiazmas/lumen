import { create } from 'zustand';
import { ApiError } from '@/api/client';
import { plusApi } from './api';

/** Dirección pública de la web de LUMEN, donde se abren los enlaces de invitación. */
const WEB_URL = process.env.EXPO_PUBLIC_WEB_URL ?? 'https://lumen.app';

export const inviteLink = (code: string) => `${WEB_URL}/i/${encodeURIComponent(code)}`;

/** Código de invitación con el que se abrió la app, hasta que la cuenta exista. Solo en memoria. */
export const usePendingInvite = create<{ code: string | null }>(() => ({ code: null }));

/**
 * Tras el alta, dice quién te invitó. Se olvida cuando el servidor contesta, también si ya no vale
 * (cuenta antigua, código propio); sin respuesta se conserva para repetirlo.
 */
export async function acceptPendingInvite() {
  const { code } = usePendingInvite.getState();
  if (!code) return;
  try {
    await plusApi.accept(code);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status === 0 || error.status >= 500) return;
  }
  usePendingInvite.setState({ code: null });
}
