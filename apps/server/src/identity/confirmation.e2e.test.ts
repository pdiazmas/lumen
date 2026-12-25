import { CURRENT_TERMS_VERSION } from '@lumen/contracts';
import { CONFIRMATION_TTL_SECONDS } from '@lumen/identity';
import { setupIdentity } from '@lumen/identity/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { loadConfig } from '../config';
import { watchContract } from '../testing/contract';
import { createApp } from '../create-app';

describe('confirmar la identidad antes de una acción delicada (EST-60, SEG-03)', () => {
  let app: NestExpressApplication;
  let mismatches: ReadonlySet<string>;
  let env: Awaited<ReturnType<typeof setupIdentity>>;
  const http = () => request(app.getHttpServer());

  async function start(confirm: 'true' | 'false') {
    env = await setupIdentity();
    const config = loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      RATE_LIMIT_PER_MINUTE: '1000',
      CONFIRM_SENSITIVE_ACTIONS: confirm,
    });
    app = await createApp({ config, identity: env.identity });
    mismatches = watchContract(app);
    const started = await http()
      .post('/v1/auth/otp/start')
      .send({
        contact: { channel: 'phone', destination: '+34612345678' },
        termsVersion: CURRENT_TERMS_VERSION,
        adultConfirmed: true,
      })
      .expect(200);
    const verified = await http()
      .post('/v1/auth/otp/verify')
      .send({
        challengeId: started.body.challengeId,
        code: env.sender.lastCode(),
        device: { name: 'iPhone de Marta', platform: 'ios' },
      })
      .expect(200);
    return { Authorization: `Bearer ${verified.body.tokens.accessToken as string}` };
  }
  afterEach(async () => {
    await app.close();
    await env.close();
    expect([...mismatches]).toEqual([]);
  });

  test('pasado el plazo, quitar el segundo paso o borrar la cuenta piden un código', async () => {
    const auth = await start('true');
    // Recién abierta, la sesión ya cuenta como confirmada.
    await http().delete('/v1/account/second-factor').set(auth).expect(204);
    env.clock.advance(CONFIRMATION_TTL_SECONDS + 1);
    const refused = await http().delete('/v1/account/second-factor').set(auth).expect(403);
    expect(refused.body.error.code).toBe('CONFIRMATION_REQUIRED');
    await http().delete('/v1/account').set(auth).send({ confirm: true }).expect(403);

    const sent = await http().post('/v1/account/confirmation').set(auth).send({}).expect(200);
    expect(sent.body.channel).toBe('phone');
    await http()
      .post('/v1/account/confirmation/verify')
      .set(auth)
      .send({ challengeId: sent.body.challengeId, code: '000000' })
      .expect(401);
    await http()
      .post('/v1/account/confirmation/verify')
      .set(auth)
      .send({ challengeId: sent.body.challengeId, code: env.sender.lastCode() })
      .expect(204);
    await http().delete('/v1/account/second-factor').set(auth).expect(204);
    await http().delete('/v1/account').set(auth).send({ confirm: true }).expect(204);
  });

  test('con la opción apagada no se pide nada', async () => {
    const auth = await start('false');
    env.clock.advance(CONFIRMATION_TTL_SECONDS + 1);
    await http().delete('/v1/account/second-factor').set(auth).expect(204);
  });
});
