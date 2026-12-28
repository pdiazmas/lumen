import {
  AccessMethodsSchema,
  AccountContactsResponseSchema,
  AccountSchema,
  CURRENT_TERMS_VERSION,
  AuthResultSchema,
  ConfirmationStartSchema,
  OtpStartResponseSchema,
  PasskeyOptionsResponseSchema,
  PasskeySchema,
  SessionSchema,
  UsernameAvailabilitySchema,
  VerificationResultSchema,
  VerificationStartResponseSchema,
  type ContactChannel,
  type ContactStartRequest,
  type ContactVerifyRequest,
  type DeviceInfo,
  type EnableSecondFactorRequest,
  type Locale,
  type OtpStartRequest,
  type SetUsernameRequest,
} from '@lumen/contracts';
import { Platform } from 'react-native';
import { z } from 'zod';
import { i18n } from '@/shell/i18n';
import { authedRequest } from '@/state/session';
import { request, WAKE_TIMEOUT_MS } from './client';

/** Nombre del dispositivo para la lista de sesiones. El usuario lo verá en «Sesiones abiertas». */
export function currentDevice(): DeviceInfo {
  switch (Platform.OS) {
    case 'ios':
      return { name: 'iPhone', platform: 'ios' };
    case 'android':
      return { name: 'Android', platform: 'android' };
    default:
      return { name: i18n.t('auth.browser'), platform: 'web' };
  }
}

export const authApi = {
  /** Despierta el servidor mientras se lee la bienvenida: lo que conteste da igual. */
  wake: () => request('/v1/health', { timeoutMs: WAKE_TIMEOUT_MS }).catch(() => undefined),
  methods: () =>
    request('/v1/auth/methods', { schema: AccessMethodsSchema, timeoutMs: WAKE_TIMEOUT_MS }),
  startCode: (body: OtpStartRequest) =>
    request('/v1/auth/otp/start', {
      method: 'POST',
      body,
      schema: OtpStartResponseSchema,
      // Repetirlo mandaría otro código, y solo vale el último (ESP9-05).
      timeoutMs: WAKE_TIMEOUT_MS,
    }),
  verifyCode: (challengeId: string, code: string) =>
    request('/v1/auth/otp/verify', {
      method: 'POST',
      body: { challengeId, code, device: currentDevice() },
      schema: AuthResultSchema,
    }),
  secondFactor: (pendingId: string, password: string) =>
    request('/v1/auth/second-factor', {
      method: 'POST',
      body: { pendingId, password },
      schema: AuthResultSchema,
    }),
  passkeyOptions: () =>
    request('/v1/auth/passkey/options', { method: 'POST', schema: PasskeyOptionsResponseSchema }),
  passkeyVerify: (challengeId: string, response: unknown) =>
    request('/v1/auth/passkey/verify', {
      method: 'POST',
      body: { challengeId, response, device: currentDevice() },
      schema: AuthResultSchema,
    }),
};

export const accountApi = {
  me: () => authedRequest('/v1/account', { schema: AccountSchema }),
  acceptTerms: () =>
    authedRequest('/v1/account/terms', {
      method: 'PUT',
      body: { version: CURRENT_TERMS_VERSION },
    }),
  usernameAvailable: (username: string) =>
    authedRequest(`/v1/account/username-availability/${encodeURIComponent(username)}`, {
      schema: UsernameAvailabilitySchema,
    }),
  setUsername: (body: SetUsernameRequest) =>
    authedRequest('/v1/account/username', { method: 'PUT', body }),
  enableSecondFactor: (body: EnableSecondFactorRequest) =>
    authedRequest('/v1/account/second-factor', { method: 'PUT', body }),
  disableSecondFactor: () => authedRequest('/v1/account/second-factor', { method: 'DELETE' }),
  contacts: async () =>
    (await authedRequest('/v1/account/contacts', { schema: AccountContactsResponseSchema }))
      .contacts,
  /** Manda un código al correo o teléfono nuevo; hasta comprobarlo no cambia nada. */
  startContact: (body: ContactStartRequest) =>
    authedRequest('/v1/account/contacts', {
      method: 'POST',
      body,
      schema: OtpStartResponseSchema,
    }),
  verifyContact: (body: ContactVerifyRequest) =>
    authedRequest('/v1/account/contacts/verify', { method: 'POST', body }),
  removeContact: (channel: ContactChannel) =>
    authedRequest(`/v1/account/contacts/${channel}`, { method: 'DELETE' }),
  passkeys: () => authedRequest('/v1/account/passkeys', { schema: z.array(PasskeySchema) }),
  passkeyOptions: () =>
    authedRequest('/v1/account/passkeys/options', {
      method: 'POST',
      schema: PasskeyOptionsResponseSchema,
    }),
  addPasskey: (challengeId: string, name: string, response: unknown) =>
    authedRequest('/v1/account/passkeys', {
      method: 'POST',
      body: { challengeId, name, response },
      schema: PasskeySchema,
    }),
  removePasskey: (id: string) =>
    authedRequest(`/v1/account/passkeys/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** Pide un código para confirmar la identidad antes de una acción delicada (EST-60). */
  startConfirmation: (language: Locale) =>
    authedRequest('/v1/account/confirmation', {
      method: 'POST',
      body: { language },
      schema: ConfirmationStartSchema,
    }),
  /** Falla con `CONFIRMATION_REQUIRED` si no se ha confirmado hace poco. */
  checkConfirmation: () => authedRequest('/v1/account/confirmation'),
  confirmIdentity: (challengeId: string, code: string) =>
    authedRequest('/v1/account/confirmation/verify', {
      method: 'POST',
      body: { challengeId, code },
    }),
  sessions: () => authedRequest('/v1/account/sessions', { schema: z.array(SessionSchema) }),
  closeSession: (id: string) => authedRequest(`/v1/account/sessions/${id}`, { method: 'DELETE' }),
  closeOtherSessions: () => authedRequest('/v1/account/sessions', { method: 'DELETE' }),
  startVerification: () =>
    authedRequest('/v1/identity-verification', {
      method: 'POST',
      schema: VerificationStartResponseSchema,
    }),
  completeVerification: (sessionId: string) =>
    authedRequest(`/v1/identity-verification/${encodeURIComponent(sessionId)}/complete`, {
      method: 'POST',
      schema: VerificationResultSchema,
    }),
};
