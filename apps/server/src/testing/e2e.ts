import { CURRENT_TERMS_VERSION } from '@lumen/contracts';
import { setupIdentity, signUp } from '@lumen/identity/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { loadConfig } from '../config';
import { createApp } from '../create-app';
import { watchContract } from './contract';

/** PNG sintético de 1 × 1 píxel. */
export const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const device = { name: 'iPhone', platform: 'ios' as const };
let phoneNumber = 0;

/** Alta por la API con código de un solo uso y @usuario, como en la app (pruebas e2e). */
export async function signUpUser(
  app: NestExpressApplication,
  identityEnv: Awaited<ReturnType<typeof setupIdentity>>,
  username: string,
) {
  const http = () => request(app.getHttpServer());
  const phone = nextPhone();
  const start = await http()
    .post('/v1/auth/otp/start')
    .send({
      contact: { channel: 'phone', destination: phone },
      termsVersion: CURRENT_TERMS_VERSION,
      adultConfirmed: true,
    })
    .expect(200);
  const verify = await http()
    .post('/v1/auth/otp/verify')
    .send({ challengeId: start.body.challengeId, code: identityEnv.sender.lastCode(), device })
    .expect(200);
  return withUsername(app, verify.body.account.id, verify.body.tokens.accessToken, username, phone);
}

/**
 * Alta directa en Identidad, sin pasar por el límite de altas por IP de la API: para sembrar
 * muchas personas en las pruebas de carga. El @usuario se elige por la API, como en la app.
 */
export async function seedUser(
  app: NestExpressApplication,
  identityEnv: Awaited<ReturnType<typeof setupIdentity>>,
  username: string,
) {
  const phone = nextPhone();
  const session = await signUp(identityEnv, device, phone);
  return withUsername(app, session.account.id, session.tokens.accessToken, username, phone);
}

const nextPhone = () => `+3461200${String(++phoneNumber).padStart(4, '0')}`;

async function withUsername(
  app: NestExpressApplication,
  accountId: string,
  token: string,
  username: string,
  phone: string,
) {
  const auth = { Authorization: `Bearer ${token}` };
  await request(app.getHttpServer())
    .put('/v1/account/username')
    .set(auth)
    .send({ username, displayName: username })
    .expect(204);
  return { accountId, token, auth, phone };
}

/** Verificación de identidad con el proveedor simulado (aprobada por defecto en las pruebas). */
export async function verifyIdentity(app: NestExpressApplication, auth: Record<string, string>) {
  const http = () => request(app.getHttpServer());
  const start = await http().post('/v1/identity-verification').set(auth).expect(200);
  await http()
    .post(`/v1/identity-verification/${start.body.sessionId}/complete`)
    .set(auth)
    .expect(200);
}

type IdentityEnv = Awaited<ReturnType<typeof setupIdentity>>;
type IdentityApp = {
  app: NestExpressApplication;
  env: IdentityEnv;
  /** Respuestas que no cuadran con el contrato. */
  mismatches: ReadonlySet<string>;
};

/** Servidor con solo la identidad, para las pruebas de sus rutas. Se cierra con `closeIdentityApp`. */
export async function identityApp(): Promise<IdentityApp> {
  const env = await setupIdentity();
  const config = loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    RATE_LIMIT_PER_MINUTE: '1000',
  });
  const app = await createApp({ config, identity: env.identity });
  return { env, app, mismatches: watchContract(app) };
}

export async function closeIdentityApp({ app, env, mismatches }: IdentityApp) {
  await app.close();
  await env.close();
  expect([...mismatches]).toEqual([]);
}
