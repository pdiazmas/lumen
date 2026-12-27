import { safetyApi } from '@/api/safety';
import { useMessaging } from './state';

/** Bloquea a una persona. Si se está hablando con ella, primero se corta la llamada. */
export async function blockAccount(accountId: string): Promise<void> {
  await useMessaging.getState().calls?.dropWith(accountId);
  await safetyApi.block(accountId);
}
