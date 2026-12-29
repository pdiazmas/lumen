import 'reflect-metadata';
import {
  APP_CONTRACT,
  APP_CONTRACT_HEADER,
  LumenError,
  OLDEST_APP_CONTRACT,
  PANEL_CONTRACT,
  PANEL_CONTRACT_HEADER,
} from '@lumen/contracts';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { getStorageToken, type ThrottlerStorage } from '@nestjs/throttler';
import express from 'express';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule, type AppModuleOptions } from './app.module';
import { metricsMiddleware } from './observability/metrics';
import { expressErrorHandler } from './security/errors';
import { BEARER } from './security/auth';
import { floodGate } from './security/throttling';
import { webApp } from './http/web-app';

const MESSAGING_BODY_LIMIT = '2mb';
/** Lo que el navegador recuerda que un origen puede llamar, para no preguntarlo en cada petición. */
const PREFLIGHT_SECONDS = 600;
/** Lo más que se espera sin recibir nada de alguien que está mandando un cuerpo. */
const IDLE_UPLOAD_MS = 120_000;

/** Corta las subidas que se quedan paradas: si no, ocuparían un hueco hasta una hora. */
function cutIdleUploads(req: express.Request, res: express.Response, next: express.NextFunction) {
  if (req.headers['content-length'] || req.headers['transfer-encoding']) {
    const { socket } = req;
    const cut = () => socket.destroy();
    socket.setTimeout(IDLE_UPLOAD_MS, cut);
    req.once('close', () => {
      socket.removeListener('timeout', cut);
      // Ya contestada, el plazo que cuenta es el de Node para reutilizar la conexión.
      if (!res.writableEnded) socket.setTimeout(0);
    });
  }
  next();
}

/** Una app demasiado vieja se entera, en vez de fallar en cada pantalla. Sin cabecera (panel, web) pasa. */
function requireCurrentApp(
  req: express.Request,
  _res: express.Response,
  next: express.NextFunction,
) {
  const sent = /^\d{1,4}$/.exec(req.get(APP_CONTRACT_HEADER) ?? '')?.[0];
  next(
    Number(sent ?? APP_CONTRACT) < OLDEST_APP_CONTRACT ? new LumenError('APP_OUTDATED') : undefined,
  );
}

/** Un panel de otra versión, por una pestaña abierta o una vuelta atrás, se entera a la primera (SOL-01). */
function requireSamePanel(
  req: express.Request,
  _res: express.Response,
  next: express.NextFunction,
) {
  const sent = req.get(PANEL_CONTRACT_HEADER) ?? String(PANEL_CONTRACT);
  next(sent === String(PANEL_CONTRACT) ? undefined : new LumenError('APP_OUTDATED'));
}

/** Toda la mensajería es privada: sin sesión no se leen sus 2 MB. */
function requireBearer(req: express.Request, _res: express.Response, next: express.NextFunction) {
  const allowed = req.method === 'OPTIONS' || BEARER.test(req.headers.authorization ?? '');
  next(allowed ? undefined : new LumenError('UNAUTHENTICATED'));
}

/** Crea la aplicación con la base de seguridad del servidor (reglas de código 1 a 12). */
export async function createApp(options: AppModuleOptions): Promise<NestExpressApplication> {
  const { config } = options;
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(options), {
    bodyParser: false,
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));
  app.disable('x-powered-by');
  app.use(metricsMiddleware);
  // En internet hay un proxy delante (HTTPS): la IP de cada cliente es la que él anota.
  app.set('trust proxy', config.trustedProxies || false);
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
      },
      crossOriginResourcePolicy: { policy: 'same-site' },
      hsts: { maxAge: 63072000, includeSubDomains: true, preload: true },
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );
  app.use((_req: express.Request, res: express.Response, next: express.NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });
  // El panel interno es una web aparte: sus orígenes se permiten solo si el panel está configurado.
  // Va antes que los límites: sin esto, el navegador esconde sus errores y parece que no hay red.
  const origins = [...config.corsOrigins, ...(config.staff?.webauthn.origins ?? [])];
  app.enableCors({
    origin: origins.length ? origins : false,
    credentials: false,
    exposedHeaders: ['Retry-After'],
    maxAge: PREFLIGHT_SECONDS,
  });
  app.use(floodGate(app.get<ThrottlerStorage>(getStorageToken()), config.rateLimitPerMinute));
  if (config.webDir) app.use(webApp(config.webDir));
  app.use(cutIdleUploads);
  app.use(requireCurrentApp);
  app.use('/v1/admin', requireSamePanel);
  // Claves poscuánticas y sobres cifrados pesan más: límite propio solo en la mensajería (SEC-12).
  app.use(
    '/v1/messaging',
    requireBearer,
    express.json({ limit: MESSAGING_BODY_LIMIT, strict: true, type: ['application/json'] }),
  );
  app.use(express.json({ limit: config.bodyLimit, strict: true, type: ['application/json'] }));
  app.enableShutdownHooks();
  await app.init();
  app.use(expressErrorHandler);
  return app;
}
