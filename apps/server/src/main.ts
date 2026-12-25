import { FlagService } from '@lumen/flags';
import { followPauses } from './flags/pauses';
import { createApp } from './create-app';
import { loadConfig } from './config';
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
import { S3BlobStore } from './messaging/s3-blobs';
import { startMetricsServer } from './observability/metrics';
import { checkStaffAudit, scheduleTasks } from './ops/tasks';

/** Cada cuánto se pasan las tareas de limpieza, devoluciones y pagos programados. */
const TASKS_EVERY_MS = 3_600_000;
/** Lo más que puede tardar en llegar una petición entera. */
const UPLOAD_MAX_MS = 3_600_000;
/**
 * Lo más que se espera a las peticiones en curso antes de salir: una foto en una máquina pequeña tarda
 * más de diez segundos. Menos que los 30 que dan Render y `stop_grace_period`.
 */
const SHUTDOWN_GRACE_MS = 25_000;

async function main() {
  const config = loadConfig();
  const storage = config.s3 && new S3BlobStore(config.s3);
  const { identity, devOutbox, sender } = await bootstrapIdentity(config);
  // Las que no dependen entre sí, a la vez: quien despierta al servidor espera lo que tarde esto.
  const [{ messaging, hub }, { social }, { citas }, { wallet }, { support }, { analytics }] =
    await Promise.all([
      bootstrapMessaging(config, identity),
      bootstrapSocial(config, identity),
      bootstrapCitas(config, identity),
      bootstrapWallet(config, identity),
      bootstrapSupport(config),
      bootstrapAnalytics(config),
    ]);
  const [{ tienda }, { comida }] = await Promise.all([
    bootstrapTienda(config, identity, wallet),
    bootstrapComida(config, wallet),
  ]);
  const { trabajo } = await bootstrapTrabajo(config, identity, wallet, comida);
  const { moderation, staff } = await bootstrapModeration(
    config,
    { identity, messaging, social, citas, tienda, trabajo },
    sender,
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
  if (staff) await followPauses(flags, staff);
  const server = await app.listen(config.port, config.host);
  // Un vídeo o una copia de chats con mala red pasa de los 5 minutos que da Node por defecto; lo que
  // se queda parado lo corta antes `cutIdleUploads`.
  server.requestTimeout = UPLOAD_MAX_MS;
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
      setTimeout(() => process.exit(0), SHUTDOWN_GRACE_MS).unref();
    });
  }
  scheduleTasks(
    [
      // El dinero va primero: si el almacén de archivos no contesta, no se queda esperando detrás.
      // Devoluciones de pedidos cancelados que la Cartera no pudo hacer a la primera.
      ['devoluciones de Comida', async () => comida?.settleRefunds()],
      // Cobros que se quedaron sin pedido porque el servidor se paró a medias (EST-40).
      ['cobros de Comida', async () => comida?.settleIntents()],
      // Plazos de envío y devolución de la Tienda, y los ingresos a quien vende.
      ['ventas de la Tienda', async () => tienda?.settle(), 'tienda', 'banco'],
      // Incidencias «no llegó» sin respuesta del restaurante: pasan a soporte (SEG-28).
      ['incidencias de Comida', async () => comida?.escalateClaims()],
      // Pagos programados que vencen hoy (BAN-40).
      ['pagos programados', async () => wallet?.scheduled.runDue(), 'banco'],
      // Lo que pasa su plazo de conservación se borra cada hora (SEC-32, docs/RETENCION.md).
      ['llamadas', async () => messaging?.calls.purgeExpired()],
      ['sobres', async () => messaging?.messages.purgeUndelivered()],
      ['recomendaciones', async () => social?.recommendations.purgeExpired()],
      ['anuncios', async () => social?.ads.purgeExpired()],
      ['identidad', async () => identity?.retention.purgeExpired()],
      ['personal', async () => staff?.sessions.purgeExpired()],
      ['registro del personal', async () => staff && checkStaffAudit(staff)],
      ['avisos de contenido', async () => moderation?.retention.purgeExpired()],
      ['analítica', async () => analytics?.purgeExpired()],
      // Los archivos: adjuntos caducados y fotos y audios subidos que nadie usa (SEC-31).
      ['almacén', async () => storage?.prepare()],
      ['adjuntos', async () => messaging?.attachments.purgeExpired()],
      ['fotos de Social', async () => social?.media.purgeOrphans()],
      ['fotos de Citas', async () => citas?.purgeOrphans()],
      ['fotos de la Tienda', async () => tienda?.purgeUnusedPhotos()],
    ],
    TASKS_EVERY_MS,
    flags,
  );
}

void main();
