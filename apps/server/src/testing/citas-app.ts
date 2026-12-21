import type { Citas } from '@lumen/citas';
import { createTestCitas } from '@lumen/citas/testing';
import { setupIdentity } from '@lumen/identity/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { citasIdentityPort } from '../citas/bootstrap';
import { loadConfig } from '../config';
import { createApp } from '../create-app';
import { signUpUser, verifyIdentity } from './e2e';

interface CitasApp {
  app: NestExpressApplication;
  identityEnv: Awaited<ReturnType<typeof setupIdentity>>;
  citasEnv: Awaited<ReturnType<typeof createTestCitas>>;
}

/** Servidor con identidad y Citas reales sobre PGlite, nuevo en cada prueba (pruebas e2e). */
export function citasAppHarness() {
  let env: CitasApp | undefined;
  const current = () => {
    if (!env) throw new Error('Llama a start() al empezar la prueba');
    return env;
  };
  afterEach(async () => {
    if (!env) return;
    await env.app.close();
    await env.citasEnv.close();
    await env.identityEnv.close();
    env = undefined;
  });
  return {
    /** Arranca con los pilares de `LUMEN_PILLARS` (vacío = todos). */
    async start(pillars = '') {
      const identityEnv = await setupIdentity();
      const citasEnv = await createTestCitas(citasIdentityPort(identityEnv.identity));
      const config = loadConfig({
        NODE_ENV: 'test',
        LOG_LEVEL: 'silent',
        RATE_LIMIT_PER_MINUTE: '1000',
        LUMEN_PILLARS: pillars,
      });
      const app = await createApp({
        config,
        identity: identityEnv.identity,
        citas: citasEnv.citas,
      });
      env = { app, identityEnv, citasEnv };
    },
    citas: (): Citas => current().citasEnv.citas,
    http: () => request(current().app.getHttpServer()),
    user: (username: string) => signUpUser(current().app, current().identityEnv, username),
    verify: (auth: Record<string, string>) => verifyIdentity(current().app, auth),
  };
}
