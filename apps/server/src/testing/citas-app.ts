import type { Type } from '@nestjs/common';
import { citasSchema, type Citas } from '@lumen/citas';
import type { Identity } from '@lumen/identity';
import { parsePillarList, paysByCard, type StaffRole } from '@lumen/contracts';
import type { Staff } from '@lumen/staff';
import { createTestCitas } from '@lumen/citas/testing';
import { setupIdentity } from '@lumen/identity/testing';
import { closeTestModeration, createTestModeration } from '@lumen/moderation/testing';
import { closeTestStaff, createTestStaff, enrollMember } from '@lumen/staff/testing';
import { createTestAnalytics } from '@lumen/analytics/testing';
import { createTestMessaging } from '@lumen/messaging/testing';
import type { Social } from '@lumen/social';
import { createTestSocial } from '@lumen/social/testing';
import { closeTestSupport, createTestSupport } from '@lumen/support/testing';
import { createTestComida } from '@lumen/comida/testing';
import { FakeCardProcessor } from '@lumen/tienda';
import { createTestTienda } from '@lumen/tienda/testing';
import { createTestTrabajo } from '@lumen/trabajo/testing';
import { createTestWallet } from '@lumen/wallet/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { walletIdentityPort } from '../banco/bootstrap';
import { comidaPeople } from '../comida/bootstrap';
import { merchantPort } from '../http/ports';
import { cardMoney, tiendaPorts, walletMoney } from '../tienda/bootstrap';
import { trabajoIdentityPort, trabajoWalletPort } from '../trabajo/bootstrap';
import { citasIdentityPort } from '../citas/bootstrap';
import { accountMeasures, withProfile } from '../moderation/bootstrap';
import { identityPort as messagingIdentityPort } from '../messaging/bootstrap';
import { DeliveryHub } from '../messaging/delivery-hub';
import { socialIdentityPort } from '../social/bootstrap';
import { loadConfig } from '../config';
import { createApp } from '../create-app';
import { watchContract } from './contract';
import { seedUser, signUpUser, verifyIdentity } from './e2e';
import { messagingPhone } from './phone';

interface CitasApp {
  app: NestExpressApplication;
  mismatches: ReadonlySet<string>;
  identityEnv: Awaited<ReturnType<typeof setupIdentity>>;
  citasEnv: Awaited<ReturnType<typeof createTestCitas>>;
  moderationEnv?: Awaited<ReturnType<typeof createTestModeration>>;
  staffEnv?: Awaited<ReturnType<typeof createTestStaff>>;
  /** La primera persona de Seguridad, que invita a las demás. */
  boss?: Awaited<ReturnType<typeof enrollMember>>;
  supportEnv?: Awaited<ReturnType<typeof createTestSupport>>;
  analyticsEnv?: Awaited<ReturnType<typeof createTestAnalytics>>;
  socialEnv?: Awaited<ReturnType<typeof createTestSocial>>;
  messagingEnv?: Awaited<ReturnType<typeof createTestMessaging>>;
  walletEnv?: Awaited<ReturnType<typeof createTestWallet>>;
  comidaEnv?: Awaited<ReturnType<typeof createTestComida>>;
  tiendaEnv?: Awaited<ReturnType<typeof createTestTienda>>;
  cards: FakeCardProcessor;
  trabajoEnv?: Awaited<ReturnType<typeof createTestTrabajo>>;
}

/**
 * Servidor con identidad y Citas reales sobre PGlite, nuevo en cada prueba, y si se pide con Social,
 * mensajería, moderación, soporte y analítica (pruebas e2e y recorridos de `e2e/journeys`).
 */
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
    await env.socialEnv?.close();
    await env.messagingEnv?.close();
    await env.walletEnv?.close();
    await env.comidaEnv?.close();
    await env.tiendaEnv?.close();
    await env.trabajoEnv?.close();
    const { mismatches } = env;
    env = undefined;
    // Lo que contesta el servidor es lo que la app sabe leer (COD-08).
    expect([...mismatches]).toEqual([]);
  });
  return {
    /**
     * Arranca con los pilares de `LUMEN_PILLARS` (vacío = todos) y, si se pide, con moderación y
     * panel del personal, soporte, analítica, Social y mensajería. Con `confirm`, las acciones
     * delicadas piden haber confirmado la identidad, como en producción.
     */
    async start(
      pillars = '',
      {
        moderation = false,
        dualControl = false,
        support = false,
        analytics = false,
        social = false,
        messaging = false,
        banco = false,
        comida = false,
        tienda = false,
        trabajo = false,
        confirm = false,
      } = {},
    ) {
      const identityEnv = await setupIdentity();
      const { identity } = identityEnv;
      const citasEnv = await createTestCitas(citasIdentityPort(identity));
      const socialEnv = social ? await createTestSocial(socialIdentityPort(identity)) : undefined;
      const messagingEnv = messaging
        ? await createTestMessaging(messagingIdentityPort(identity), new DeliveryHub())
        : undefined;
      const walletEnv =
        banco || comida || tienda || trabajo
          ? await createTestWallet(walletIdentityPort(identity))
          : undefined;
      const cards = new FakeCardProcessor();
      const tiendaEnv =
        tienda && walletEnv
          ? await createTestTienda((db, clock) =>
              tiendaPorts(
                identity,
                paysByCard(parsePillarList(pillars))
                  ? cardMoney(db, cards, clock)
                  : walletMoney(walletEnv.wallet),
              ),
            )
          : undefined;
      const trabajoEnv = trabajo
        ? await createTestTrabajo(
            trabajoIdentityPort(identity),
            walletEnv && trabajoWalletPort(walletEnv.wallet),
          )
        : undefined;
      const comidaEnv = walletEnv
        ? comida
          ? await createTestComida(merchantPort(walletEnv.wallet, 'comida'), comidaPeople(identity))
          : undefined
        : undefined;
      const moderationEnv = moderation
        ? await createTestModeration({
            accounts: accountMeasures(identity, citasEnv.citas),
            accountByUsername: async (username) =>
              (await identity.directory.byUsername(username))?.accountId ?? null,
            sender: identityEnv.sender,
            enforcers: {
              ...(messagingEnv && {
                nucleo: withProfile(messagingEnv.messaging.reports, socialEnv?.social.moderation),
              }),
              citas: citasEnv.citas.moderation,
              ...(socialEnv && { social: socialEnv.social.moderation }),
              ...(comidaEnv && { comida: comidaEnv.comida.moderation }),
              ...(tiendaEnv && { tienda: tiendaEnv.tienda.moderation }),
              ...(trabajoEnv && { trabajo: trabajoEnv.trabajo.moderation }),
            },
          })
        : undefined;
      const staffEnv = moderation ? await createTestStaff({ dualControl }) : undefined;
      const supportEnv = support ? await createTestSupport(identityEnv.sender) : undefined;
      const analyticsEnv = analytics ? await createTestAnalytics() : undefined;
      const config = loadConfig({
        NODE_ENV: 'test',
        LOG_LEVEL: 'silent',
        RATE_LIMIT_PER_MINUTE: '1000',
        LUMEN_PILLARS: pillars,
        CONFIRM_SENSITIVE_ACTIONS: String(confirm),
      });
      const app = await createApp({
        config,
        identity,
        citas: citasEnv.citas,
        social: socialEnv?.social,
        messaging: messagingEnv?.messaging,
        moderation: moderationEnv?.moderation,
        staff: staffEnv?.staff,
        support: supportEnv?.support,
        analytics: analyticsEnv?.analytics,
        wallet: walletEnv?.wallet,
        comida: comidaEnv?.comida,
        tienda: tiendaEnv?.tienda,
        trabajo: trabajoEnv?.trabajo,
      });
      env = {
        app,
        mismatches: watchContract(app),
        identityEnv,
        citasEnv,
        moderationEnv,
        staffEnv,
        supportEnv,
        analyticsEnv,
        socialEnv,
        messagingEnv,
        walletEnv,
        comidaEnv,
        tiendaEnv,
        cards,
        trabajoEnv,
      };
    },
    citas: (): Citas => current().citasEnv.citas,
    identity: (): Identity => current().identityEnv.identity,
    social: (): Social => current().socialEnv!.social,
    staff: (): Staff => current().staffEnv!.staff,
    /** Reloj del personal, para probar plazos. */
    staffClock: () => current().staffEnv!.clock,
    clock: () => current().identityEnv.clock,
    /** Reloj de Comida, para que un pedido llegue. */
    comidaClock: () => current().comidaEnv!.clock,
    /** El proveedor de tarjetas simulado de la Tienda sin Banco. */
    cards: () => current().cards,
    tiendaClock: () => current().tiendaEnv!.clock,
    /** El proveedor de verificación simulado: se elige qué contesta. */
    verifier: () => current().identityEnv.verifier,
    /** Correos y SMS que han salido, con su plantilla. */
    sent: () => current().identityEnv.sender.sent,
    /**
     * Sesión del personal con llave (con moderación): la primera persona de Seguridad y, si se pide
     * otro rol, alguien que ella invita con ese rol.
     */
    staffAuth: async (role: StaffRole = 'seguridad') => {
      const env = current();
      const { staff } = env.staffEnv!;
      const boss = (env.boss ??= await enrollMember(
        staff,
        await staff.keys.bootstrapInvite('Rosa F.'),
      ));
      const member =
        role === 'seguridad'
          ? boss
          : await enrollMember(
              staff,
              await staff.keys.invite(boss.memberId, { name: 'Núria V.', role }),
            );
      return { Authorization: `Bearer ${member.token}` };
    },
    /** Lo que deja en Citas una cuenta anterior a la que le retiraron el perfil. */
    inheritRemoval: async (accountId: string, until: Date): Promise<void> => {
      await current()
        .citasEnv.db.insert(citasSchema.removals)
        .values({ accountId, removedAt: new Date(), until });
    },
    http: () => request(current().app.getHttpServer()),
    /** Un servicio del servidor arrancado, para preparar lo que no tiene ruta (moderación). */
    service: <T>(token: Type<T> | string | symbol) => current().app.get<T>(token),
    /** Arranca el servidor en un puerto libre y da su dirección (pruebas de carga con fetch). */
    listen: async () => {
      const { app } = current();
      await app.listen(0, '127.0.0.1');
      return app.getUrl();
    },
    user: (username: string) => signUpUser(current().app, current().identityEnv, username),
    /** Alta sin el límite de altas por IP, para sembrar muchas personas (pruebas de carga). */
    seed: (username: string) => seedUser(current().app, current().identityEnv, username),
    /** Móvil con la mensajería cifrada de la app para una persona ya dada de alta. */
    phone: (person: { accountId: string; auth: Record<string, string> }) =>
      messagingPhone(current().app.getHttpServer(), person),
    verify: (auth: Record<string, string>) => verifyIdentity(current().app, auth),
  };
}
