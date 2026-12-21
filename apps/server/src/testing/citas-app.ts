import type { Citas } from '@lumen/citas';
import type { Identity } from '@lumen/identity';
import type { Staff } from '@lumen/staff';
import { createTestCitas } from '@lumen/citas/testing';
import { setupIdentity } from '@lumen/identity/testing';
import { closeTestModeration, createTestModeration } from '@lumen/moderation/testing';
import { closeTestStaff, createTestStaff } from '@lumen/staff/testing';
import { createTestAnalytics } from '@lumen/analytics/testing';
import { closeTestSupport, createTestSupport } from '@lumen/support/testing';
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
  moderationEnv?: Awaited<ReturnType<typeof createTestModeration>>;
  staffEnv?: Awaited<ReturnType<typeof createTestStaff>>;
  supportEnv?: Awaited<ReturnType<typeof createTestSupport>>;
  analyticsEnv?: Awaited<ReturnType<typeof createTestAnalytics>>;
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
    await closeTestModeration();
    await closeTestStaff();
    await closeTestSupport();
    await env.analyticsEnv?.close();
    env = undefined;
  });
  return {
    /**
     * Arranca con los pilares de `LUMEN_PILLARS` (vacío = todos) y, si se pide, con moderación y
     * panel del personal.
     */
    async start(pillars = '', { moderation = false, support = false, analytics = false } = {}) {
      const identityEnv = await setupIdentity();
      const citasEnv = await createTestCitas(citasIdentityPort(identityEnv.identity));
      const moderationEnv = moderation
        ? await createTestModeration({
            accounts: identityEnv.identity.staff,
            enforcers: { citas: citasEnv.citas.moderation },
          })
        : undefined;
      const staffEnv = moderation ? await createTestStaff() : undefined;
      const supportEnv = support ? await createTestSupport() : undefined;
      const analyticsEnv = analytics ? await createTestAnalytics() : undefined;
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
        moderation: moderationEnv?.moderation,
        staff: staffEnv?.staff,
        support: supportEnv?.support,
        analytics: analyticsEnv?.analytics,
      });
      env = { app, identityEnv, citasEnv, moderationEnv, staffEnv, supportEnv, analyticsEnv };
    },
    citas: (): Citas => current().citasEnv.citas,
    identity: (): Identity => current().identityEnv.identity,
    staff: (): Staff => current().staffEnv!.staff,
    http: () => request(current().app.getHttpServer()),
    user: (username: string) => signUpUser(current().app, current().identityEnv, username),
    verify: (auth: Record<string, string>) => verifyIdentity(current().app, auth),
  };
}
