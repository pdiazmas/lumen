import { FlagService } from '@lumen/flags';
import { followPauses } from './flags/pauses';
import { createApp } from './create-app';
import { loadConfig, unknownVariables, type AppConfig } from './config';
import { CENTER_SOURCES, centerFor, type PillarSource } from './center/center.controller';
import { PushGate } from './push/push-gate';
import { PushNotices } from './push/push-notices';
import { bootstrapIdentity } from './identity/bootstrap';
import { SessionVerifier } from './identity/verifier';
import { bootstrapMessaging } from './messaging/bootstrap';
import { bootstrapCitas } from './citas/bootstrap';
import { bootstrapSocial } from './social/bootstrap';
import { bootstrapModeration } from './moderation/bootstrap';
import { bootstrapAnalytics } from './analytics/bootstrap';
import { bootstrapWallet } from './banco/bootstrap';
import { bootstrapComida } from './comida/bootstrap';
import { bootstrapTienda } from './tienda/bootstrap';
import { bootstrapTrabajo } from './trabajo/bootstrap';
import { bootstrapSupport } from './support/bootstrap';
import { rememberDatabases } from './database';
import { AccountDeletion } from './identity/account-deletion';
import { S3BlobStore } from './messaging/s3-blobs';
import { followRequests } from './http/draining';
import { startMetricsServer } from './observability/metrics';
import { messageOutcomes, rememberOutcomes } from './observability/outcomes';
import { VERSION } from './observability/version';
import { TaskAlerts } from './ops/alerts';
import { reconcile } from './ops/reconcile';
import { checkSpace, checkStaffAudit, TaskRunner } from './ops/tasks';
import { safeError } from './security/logging';
import { EDITION, paysByCard, type EvidenceHold } from '@lumen/contracts';
import type { Trabajo } from '@lumen/trabajo';
import { Logger } from '@nestjs/common';

/** Cada cuánto se pasan las tareas de limpieza, devoluciones y pagos programados. */
const TASKS_EVERY_MS = 3_600_000;
/** Lo que puede tardar en sonar un aviso que no es un mensaje. */
const PUSH_EVERY_MS = 5 * 60_000;
/** Lo más que puede tardar en llegar una petición entera. */
const UPLOAD_MAX_MS = 3_600_000;
/**
 * Lo más que se espera a las peticiones y a la tarea en curso antes de salir: una foto en una máquina pequeña tarda
 * más de diez segundos. Menos que los 30 que dan Render y `stop_grace_period`.
 */
const SHUTDOWN_GRACE_MS = 25_000;
/** Lo que se espera a quien aún no ha acabado de mandar su petición. */
const HALF_SENT_GRACE_MS = 5_000;

const logger = new Logger('Arranque');

/** Con qué arranca, sin un solo secreto: lo que falta o sobra se ve aquí y no cuando alguien se queja. */
const summary = (config: AppConfig) => ({
  version: VERSION,
  env: config.env,
  pillars: config.pillars,
  email: Boolean(config.email),
  sms: config.sms?.prefixes ?? false,
  s3: Boolean(config.s3),
  calls: Boolean(config.livekit),
  push: Boolean(config.apns),
  androidPush: Boolean(config.google),
  webPush: Boolean(config.webDir && config.publicUrl),
  metrics: Boolean(config.metrics),
  dualControl: config.staff?.dualControl ?? false,
  confirmSensitive: config.confirmSensitive,
  bank: config.ledger && {
    ...config.ledger.limits,
    exteriorWaitDays: config.ledger.exteriorWaitDays ?? 'por defecto',
  },
});

async function main() {
  // Sin LUMEN_PILLARS mandan los pilares de la edición de la rama.
  const config = loadConfig({
    ...process.env,
    LUMEN_PILLARS: process.env.LUMEN_PILLARS || EDITION.pillars,
  });
  logger.log(summary(config), 'Configuración');
  const unknown = unknownVariables();
  if (unknown.length) logger.warn({ unknown }, 'Hay variables que nadie lee');
  const storage = config.s3 && new S3BlobStore(config.s3);
  const { identity, devOutbox, sender } = await bootstrapIdentity(config);
  // Trabajo arranca después de la Cartera, que le pregunta lo que deben las empresas.
  const wages: Partial<Pick<Trabajo, 'owedWages'>> = {};
  // Las que no dependen entre sí, a la vez: quien despierta al servidor espera lo que tarde esto.
  const [{ messaging, hub }, { social }, { citas }, { wallet }, { support }, { analytics }] =
    await Promise.all([
      bootstrapMessaging(config, identity),
      bootstrapSocial(config, identity),
      bootstrapCitas(config, identity),
      bootstrapWallet(config, identity, async (id) => (await wages.owedWages?.(id)) ?? 0),
      bootstrapSupport(config, sender),
      bootstrapAnalytics(config),
    ]);
  const [{ tienda }, { comida }] = await Promise.all([
    bootstrapTienda(config, identity, wallet),
    bootstrapComida(config, identity, wallet),
  ]);
  const { trabajo } = await bootstrapTrabajo(config, identity, wallet, comida);
  wages.owedWages = trabajo?.owedWages;
  const { moderation, staff } = await bootstrapModeration(
    config,
    { identity, messaging, social, citas, comida, tienda, trabajo },
    sender,
  );
  // Sin esperar: quien despierta al servidor no tiene por qué notarlo.
  void rememberDatabases().catch((error: unknown) =>
    logger.warn({ error: safeError(error) }, 'No se ha podido apuntar qué bases hay'),
  );
  const app = await createApp({
    config,
    identity,
    messaging,
    social,
    citas,
    moderation,
    staff,
    support,
    analytics,
    wallet,
    comida,
    tienda,
    trabajo,
    devOutbox,
  });
  const flags = app.get(FlagService);
  if (staff) {
    await followPauses(flags, staff);
    await rememberOutcomes(messageOutcomes, staff);
  }
  const gate = identity && app.get(PushGate);
  const push =
    identity && gate
      ? new PushNotices(identity, gate, async (target) =>
          (
            await centerFor(
              identity,
              app.get<PillarSource[]>(CENTER_SOURCES),
              flags,
              target.accountId,
            )
          ).notices(target),
        )
      : undefined;
  if (gate) Object.assign(gate, { notices: push, mailbox: identity?.pushTokens });
  if (push && identity)
    identity.approvals.onAsked = (accountId) =>
      void push
        .tellAccount(accountId)
        .catch((error: unknown) =>
          logger.warn({ error: safeError(error) }, 'No ha salido el aviso de algo por aprobar'),
        );
  if (push && hub) hub.onAway = (message) => void push.message(message);
  const server = await app.listen(config.port, config.host);
  // Un vídeo o una copia de chats con mala red pasa de los 5 minutos que da Node por defecto; lo que
  // se queda parado lo corta antes `cutIdleUploads`.
  server.requestTimeout = UPLOAD_MAX_MS;
  const cutHalfSent = followRequests(server);
  if (config.metrics) startMetricsServer(config.metrics.port, config.metrics.host);
  if (identity && messaging && hub) {
    hub.attach(
      app.getHttpServer(),
      new SessionVerifier(identity),
      messaging,
      config.corsOrigins,
      config.trustedProxies,
    );
  }
  // Al parar (cada despliegue), los canales abiertos se cortan ya: las apps reconectan con el
  // proceso nuevo en vez de quedarse colgadas de este, y el cierre no espera a nadie.
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      hub?.close();
      setTimeout(cutHalfSent, HALF_SENT_GRACE_MS).unref();
      setTimeout(() => process.exit(0), SHUTDOWN_GRACE_MS).unref();
    });
  }
  if (push) {
    const sweep = () =>
      push
        .sweep()
        .catch((error: unknown) =>
          logger.warn({ error: safeError(error) }, 'No han salido todos los avisos push'),
        );
    setInterval(() => void sweep(), PUSH_EVERY_MS).unref();
  }
  // Las pruebas de una denuncia duran lo que su caso, y eso solo lo sabe la moderación.
  const holding: EvidenceHold = async (refs) =>
    moderation ? moderation.retention.holding(refs) : new Set();
  const alerts =
    staff && sender && config.email
      ? new TaskAlerts(staff.outages, sender, config.email.alerts)
      : undefined;
  app.get(TaskRunner).start(
    [
      // El dinero va primero: si el almacén de archivos no contesta, no se queda esperando detrás.
      // Devoluciones de pedidos cancelados que la Cartera no pudo hacer a la primera.
      ['devoluciones de Comida', async () => comida?.settleRefunds()],
      // Cobros que se quedaron sin pedido porque el servidor se paró a medias (EST-40).
      ['cobros de Comida', async () => comida?.settleIntents()],
      // Ventas de restaurantes cuya cuenta cerró la moderación: nadie puede entrar a cobrarlas.
      ['ventas de cuentas cerradas', async () => comida?.settleClosed(), 'banco'],
      // Ingresos a restaurantes que se quedaron a medias (R10A-06).
      ['liquidaciones de Comida', async () => comida?.settlePayouts(), 'banco'],
      // Plazos de envío y devolución de la Tienda, y los ingresos a quien vende.
      [
        'ventas de la Tienda',
        async () => tienda?.settle(),
        'tienda',
        ...(paysByCard(config.pillars) ? [] : (['banco'] as const)),
      ],
      // Después: lo que se llegó a cobrar sin pedido ya está devuelto.
      ['tarjetas sin usar', async () => tienda?.releaseCards()],
      // Incidencias «no llegó» sin respuesta del restaurante: pasan a soporte (SEG-28).
      ['incidencias de Comida', async () => comida?.escalateClaims()],
      ['datos caducados de Comida', async () => comida?.purgeExpired()],
      // Pagos programados que vencen hoy (BAN-40).
      ['pagos programados', async () => wallet?.scheduled.runDue(), 'banco'],
      ['compras rechazadas', async () => wallet?.cards.purgeExpired(), 'banco'],
      // Después de las del dinero: lo que ellas arreglan ya no cuenta como descuadre.
      ['conciliación', async () => wallet && reconcile(wallet, comida, tienda), 'banco'],
      // Lo que pasa su plazo de conservación se borra cada hora (SEC-32, docs/RETENCION.md).
      ['llamadas', async () => messaging?.calls.purgeExpired()],
      ['sobres', async () => messaging?.messages.purgeUndelivered()],
      ['copias sueltas', async () => messaging?.backups.purgeLoose()],
      ['móviles sin sesión', async () => messaging?.devices.purgeClosed()],
      ['recomendaciones', async () => social?.recommendations.purgeExpired()],
      ['visitas de historias', async () => social?.stories.purgeExpired()],
      ['anuncios', async () => social?.ads.purgeExpired()],
      ['matches terminados', async () => citas?.purgeExpired(holding)],
      // Lo que se borró después de la copia a la que se ha vuelto (SIM-09).
      ['bajas repetidas', async () => identity && app.get(AccountDeletion).repeat()],
      ['identidad', async () => identity?.retention.purgeExpired()],
      ['personal', async () => staff?.sessions.purgeExpired()],
      ['registro del personal', async () => staff && checkStaffAudit(staff)],
      ['pruebas de los chats', async () => messaging?.reports.purgeExpired(holding)],
      ['pruebas de Social', async () => social?.safety.purgeExpired(holding)],
      ['pruebas de la Tienda', async () => tienda?.moderation.purgeExpired(holding)],
      ['avisos de contenido', async () => moderation?.retention.purgeExpired()],
      [
        'verificaciones a medias',
        async () => {
          // La simulada contesta siempre, también por quien no llegó a hacerla.
          if (!identity || !config.identity?.didit) return;
          for (const accountId of await identity.verification.settle())
            await citas?.plans.change(accountId, { plan: 'gratis' });
        },
      ],
      ['fotos por revisar', async () => moderation?.media.run()],
      ['menores', async () => moderation?.intake.minors((await identity?.staff.underage()) ?? [])],
      ['soporte sin cuenta', async () => support?.cases.purgeExpired()],
      ['analítica', async () => analytics?.purgeExpired()],
      ['espacio de las bases', () => checkSpace(config.databaseLimit)],
      // Los archivos: adjuntos caducados y fotos y audios subidos que nadie usa (SEC-31).
      ['almacén', async () => storage?.prepare()],
      ['adjuntos', async () => messaging?.attachments.purgeExpired()],
      ['fotos de Social', async () => social?.media.purgeOrphans()],
      ['fotos de Citas', async () => citas?.purgeOrphans()],
      ['fotos de la Tienda', async () => tienda?.purgeUnusedPhotos()],
    ],
    TASKS_EVERY_MS,
    async (passed, failed) => alerts?.after(passed, failed),
  );
}

// Sin esto Node escribe el error entero, y el de una consulta lleva los datos de alguien (VIG-09).
process.on('uncaughtException', (error) => {
  logger.fatal({ error: safeError(error) }, 'Error sin atender: el servidor se para');
  process.exit(1);
});

// Al arrancar aún no hay datos de nadie, y el mensaje dice qué falta.
main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
