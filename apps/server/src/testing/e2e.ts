import { CURRENT_TERMS_VERSION } from '@lumen/contracts';
import type { setupIdentity } from '@lumen/identity/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';

/** PNG sintético de 1 × 1 píxel. */
export const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const device = { name: 'iPhone', platform: 'ios' };
let phoneNumber = 0;

/** Alta por la API con código de un solo uso y @usuario, como en la app (pruebas e2e). */
export async function signUpUser(
  app: NestExpressApplication,
  identityEnv: Awaited<ReturnType<typeof setupIdentity>>,
  username: string,
) {
  const http = () => request(app.getHttpServer());
  const phone = `+3461200${String(++phoneNumber).padStart(4, '0')}`;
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
  const token = verify.body.tokens.accessToken as string;
  const auth = { Authorization: `Bearer ${token}` };
  await http()
    .put('/v1/account/username')
    .set(auth)
    .send({ username, displayName: username })
    .expect(204);
  return { accountId: verify.body.account.id as string, token, auth, phone };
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
