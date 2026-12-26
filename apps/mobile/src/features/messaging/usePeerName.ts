import { useCallback } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';

/**
 * De una cuenta que ya no está (o que te ha bloqueado) se dice, en vez de dejar el hueco. Sin conexión
 * no se sabe: null.
 */
export const goneName = (t: TFunction) => (error: unknown) =>
  (error as { code?: unknown }).code === 'NOT_FOUND' ? t('messages.accountGone') : null;

/** Nombre visible de una conversación: el del grupo o el del contacto (nombre o @usuario). */
export function usePeerName(peerId: string): string {
  const { t } = useTranslation();
  const read = useCallback(
    async (r: MessagingRuntime) => (peerId ? r.displayName(peerId).catch(goneName(t)) : null),
    [peerId, t],
  );
  const name = useMessagingData(read);
  // Solo un grupo puede no tener nombre: una persona siempre tiene al menos su @usuario.
  return name === '' ? t('messages.unnamedGroup') : (name ?? '');
}
