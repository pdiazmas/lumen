import {
  AccessMethodsSchema,
  AccountSchema,
  AuthResultSchema,
  ConfirmationStartSchema,
  OtpStartResponseSchema,
  PasskeyOptionsResponseSchema,
  PasskeySchema,
  SessionSchema,
  UsernameAvailabilitySchema,
  VerificationResultSchema,
  VerificationStartResponseSchema,
  type DeviceInfo,
  type EnableSecondFactorRequest,
  type Locale,
  type OtpStartRequest,
  type SetUsernameRequest,
} from '@lumen/contracts';
import { Platform } from 'react-native';
import { z } from 'zod';
import { authedRequest } from '@/state/session';
import { request } from './client';

/** Nombre del dispositivo para la lista de sesiones. El usuario lo verá en «Sesiones abiertas». */
export function currentDevice(): DeviceInfo {
  switch (Platform.OS) {
    case 'ios':
      return { name: 'iPhone', platform: 'ios' };
    case 'android':
      return { name: 'Android', platform: 'android' };
    default:
      return { name: 'Navegador', platform: 'web' };
  }
}

export const authApi = {
  methods: () => request('/v1/auth/methods', { schema: AccessMethodsSchema }),
  startCode: (body: OtpStartRequest) =>
    request('/v1/auth/otp/start', { method: 'POST', body, schema: OtpStartResponseSchema }),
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
  usernameAvailable: (username: string) =>
    authedRequest(`/v1/account/username-availability/${encodeURIComponent(username)}`, {
      schema: UsernameAvailabilitySchema,
    }),
  setUsername: (body: SetUsernameRequest) =>
    authedRequest('/v1/account/username', { method: 'PUT', body }),
  enableSecondFactor: (body: EnableSecondFactorRequest) =>
    authedRequest('/v1/account/second-factor', { method: 'PUT', body }),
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
