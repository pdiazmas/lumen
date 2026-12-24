import { Logger } from '@nestjs/common';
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

/** Cada cuánto se pasan las tareas de limpieza, devoluciones y pagos programados. */
const PURGE_EVERY_MS = 3_600_000;
/** Lo que se deja a las peticiones en curso para terminar antes de salir del todo. */
const SHUTDOWN_GRACE_MS = 5_000;

async function main() {
  const config = loadConfig();
  if (config.s3) await new S3BlobStore(config.s3).prepare();
  const { identity, devOutbox } = await bootstrapIdentity(config);
  const { messaging, hub } = await bootstrapMessaging(config, identity);
  const { social } = await bootstrapSocial(config, identity);
  const { citas } = await bootstrapCitas(config, identity);
  const { wallet } = await bootstrapWallet(config, identity);
  const { tienda } = await bootstrapTienda(config, identity, wallet);
  const { moderation, staff } = await bootstrapModeration(config, {
    identity,
    messaging,
    social,
    citas,
    tienda,
  });
  const { support } = await bootstrapSupport(config);
  const { analytics } = await bootstrapAnalytics(config);
  const { comida } = await bootstrapComida(config, wallet);
  const { trabajo } = await bootstrapTrabajo(config, identity, wallet, comida);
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
  await app.listen(config.port, config.host);
  if (config.metrics) startMetricsServer(config.metrics.port, config.metrics.host);
  if (identity && messaging && hub) {
    hub.attach(app.getHttpServer(), new SessionVerifier(identity), messaging, config.corsOrigins);
  }
  // Al parar (cada despliegue), los canales abiertos se cortan ya: las apps reconectan con el
  // proceso nuevo en vez de quedarse colgadas de este, y el cierre no espera a nadie.
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      hub?.close();
      setTimeout(() => process.exit(0), SHUTDOWN_GRACE_MS).unref();
    });
  }
  // Los adjuntos y los sobres sin recoger caducan a los 30 días y las salas de llamada a las 24 horas:
  // se borran cada hora.
  /** Dinero que hay que devolver y no se ha podido: se repite en una hora, pero tiene que verse. */
  const warn = (task: string) => (error: Error) =>
    new Logger('Tareas').warn(`${task}: ${error.message}`);
  const hourly = () => {
    void messaging?.attachments.purgeExpired().catch(() => undefined);
    void messaging?.calls.purgeExpired().catch(() => undefined);
    void messaging?.messages.purgeUndelivered().catch(() => undefined);
    // Las fotos y audios subidos que nadie usa se borran al día siguiente (SEC-31), y lo que pasa
    // su plazo de conservación, cada hora (SEC-32, docs/RETENCION.md).
    void social?.media.purgeOrphans().catch(() => undefined);
    void social?.recommendations.purgeExpired().catch(() => undefined);
    void social?.ads.purgeExpired().catch(() => undefined);
    void citas?.purgeOrphans().catch(() => undefined);
    void identity?.retention.purgeExpired().catch(() => undefined);
    void analytics?.purgeExpired().catch(() => undefined);
    // Devoluciones de pedidos cancelados que la Cartera no pudo hacer a la primera.
    void comida?.settleRefunds().catch(warn('devoluciones de Comida'));
    // Cobros que se quedaron sin pedido porque el servidor se paró a medias (EST-40).
    void comida?.settleIntents().catch(warn('cobros de Comida sin pedido'));
    // Plazos de envío y devolución de la Tienda, y los ingresos a quien vende.
    void tienda?.settle().catch(() => undefined);
    void tienda?.purgeUnusedPhotos().catch(() => undefined);
    // Incidencias sin respuesta del restaurante: pasan a soporte (SEG-28).
    void comida?.escalateClaims().catch(() => undefined);
    // Pagos programados que vencen hoy (BAN-40).
    void wallet?.scheduled.runDue().catch(() => undefined);
  };
  // También al arrancar: un servidor que se duerme sin tráfico puede no llegar nunca a la hora.
  hourly();
  setInterval(hourly, PURGE_EVERY_MS).unref();
}

void main();
