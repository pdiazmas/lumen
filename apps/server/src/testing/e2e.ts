import { CURRENT_TERMS_VERSION } from '@lumen/contracts';
import type { setupIdentity } from '@lumen/identity/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';

const device = { name: 'iPhone', platform: 'ios' };
let phoneNumber = 0;

/** Alta por la API con código de un solo uso y @usuario, como en la app (pruebas e2e). */
export async function signUpUser(
  app: NestExpressApplication,
  identityEnv: Awaited<ReturnType<typeof setupIdentity>>,
  username: string,
) {
  const http = () => request(app.getHttpServer());
  const start = await http()
    .post('/v1/auth/otp/start')
    .send({
      contact: {
        channel: 'phone',
        destination: `+3461200${String(++phoneNumber).padStart(4, '0')}`,
      },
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
  return { accountId: verify.body.account.id as string, token, auth };
}
