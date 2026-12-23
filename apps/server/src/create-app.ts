import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import express from 'express';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule, type AppModuleOptions } from './app.module';
import { metricsMiddleware } from './observability/metrics';
import { expressErrorHandler } from './security/errors';

const MESSAGING_BODY_LIMIT = '2mb';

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
  app.set('trust proxy', config.env === 'production' || config.env === 'preview' ? 1 : false);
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
  // Claves poscuánticas y sobres cifrados pesan más: límite propio solo en la mensajería (SEC-12).
  app.use(
    '/v1/messaging',
    express.json({ limit: MESSAGING_BODY_LIMIT, strict: true, type: ['application/json'] }),
  );
  app.use(express.json({ limit: config.bodyLimit, strict: true, type: ['application/json'] }));
  // El panel interno es una web aparte: sus orígenes se permiten solo si el panel está configurado.
  const origins = [...config.corsOrigins, ...(config.staff?.webauthn.origins ?? [])];
  app.enableCors({
    origin: origins.length ? origins : false,
    credentials: false,
  });
  app.enableShutdownHooks();
  await app.init();
  app.use(expressErrorHandler);
  return app;
}
