import {
  AuthResultSchema,
  BlockedAccountsResponseSchema,
  NotificationPrefsSchema,
  NoticeMailboxSchema,
  PendingRecoverySchema,
  PushKeySchema,
  RecoveryStartResponseSchema,
  RecoveryStatusSchema,
  type Locale,
  type NoticeMailboxRequest,
  type NotificationPrefs,
  type PushSubscriptionRequest,
  type PushToken,
  type UnfreezeRequest,
} from '@lumen/contracts';
import { authedRequest } from '@/state/session';
import { request } from './client';
import { currentDevice } from './identity';

/** Bloqueos, avisos y bloqueo de emergencia de la cuenta propia (NUC-16, NUC-19, NUC-25). */
export const safetyApi = {
  blocked: async () =>
    (await authedRequest('/v1/blocks', { schema: BlockedAccountsResponseSchema })).blocked,
  block: (accountId: string) =>
    authedRequest('/v1/blocks', { method: 'POST', body: { accountId } }),
  unblock: (accountId: string) =>
    authedRequest(`/v1/blocks/${encodeURIComponent(accountId)}`, { method: 'DELETE' }),
  notificationPrefs: () =>
    authedRequest('/v1/notification-preferences', { schema: NotificationPrefsSchema }),
  setNotificationPrefs: (body: NotificationPrefs) =>
    authedRequest('/v1/notification-preferences', {
      method: 'PUT',
      body,
      schema: NotificationPrefsSchema,
    }),
  /** Llave con la que este iPhone recoge sus avisos (D-293). */
  openNoticeMailbox: (body: NoticeMailboxRequest) =>
    authedRequest('/v1/notice-mailbox', { method: 'POST', body, schema: NoticeMailboxSchema }),
  pushKey: () => request('/v1/push-key', { schema: PushKeySchema }),
  setPushSubscription: (body: PushSubscriptionRequest) =>
    authedRequest('/v1/push-subscription', { method: 'PUT', body }),
  setPushToken: (body: PushToken) => authedRequest('/v1/push-token', { method: 'PUT', body }),
  freeze: () => authedRequest('/v1/account/freeze', { method: 'POST' }),
  unfreeze: (body: UnfreezeRequest) =>
    authedRequest('/v1/account/unfreeze', { method: 'POST', body }),
  /** Dejar el plan de pago de Citas, también con la cuenta congelada. */
  leaveDatingPlan: () => authedRequest('/v1/citas/plan', { method: 'DELETE' }),
  pendingRecovery: () => authedRequest('/v1/account/recovery', { schema: PendingRecoverySchema }),
  cancelRecovery: () => authedRequest('/v1/account/recovery', { method: 'DELETE' }),
};

/** Recuperar la cuenta sin sesión (NUC-14). El identificador viaja siempre en el cuerpo. */
export const recoveryApi = {
  start: (username: string) =>
    request('/v1/recovery', {
      method: 'POST',
      body: { username },
      schema: RecoveryStartResponseSchema,
    }),
  verify: (recoveryId: string, language: Locale) =>
    request('/v1/recovery/verify', {
      method: 'POST',
      body: { recoveryId, language },
      schema: RecoveryStatusSchema,
    }),
  status: (recoveryId: string) =>
    request('/v1/recovery/status', {
      method: 'POST',
      body: { recoveryId },
      schema: RecoveryStatusSchema,
    }),
  finish: (recoveryId: string) =>
    request('/v1/recovery/finish', {
      method: 'POST',
      body: { recoveryId, device: currentDevice() },
      schema: AuthResultSchema,
    }),
};
