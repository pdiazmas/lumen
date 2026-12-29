import express from 'express';
import helmet from 'helmet';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** Lo que Expo publica con la huella en el nombre: si cambia, cambia de dirección. */
const FINGERPRINTED = /[/\\](_expo|assets)[/\\]/;
const YEAR_SECONDS = 31_536_000;
/** Lo que el servidor contesta por su cuenta: aquí una dirección que no existe es un 404, no la app. */
const API = /^\/v1(\/|$)/;

const security = helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'self'"],
      // `wasm-unsafe-eval` solo deja compilar WebAssembly (libsodium), no evaluar texto.
      scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
      // react-native-web escribe sus estilos en la página.
      styleSrc: ["'self'", "'unsafe-inline'"],
      // Las fotos y los vídeos se bajan con la sesión y se enseñan desde la memoria del navegador.
      imgSrc: ["'self'", 'blob:', 'data:'],
      mediaSrc: ["'self'", 'blob:', 'data:'],
      connectSrc: ["'self'", 'blob:', 'data:'],
      workerSrc: ["'self'", 'blob:'],
      objectSrc: ["'none'"],
      baseUri: ["'none'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
    },
  },
  hsts: { maxAge: 63_072_000, includeSubDomains: true, preload: true },
  referrerPolicy: { policy: 'no-referrer' },
});

/**
 * La app en el navegador (TRV-16), servida desde el mismo sitio que la API: sin CORS ni otro
 * alojamiento. `dir` es lo que deja `pnpm --filter @lumen/mobile export:web`.
 */
export function webApp(dir: string): express.Router {
  const index = join(dir, 'index.html');
  if (!existsSync(index)) throw new Error(`WEB_DIR no tiene la web compilada: falta ${index}`);
  const router = express.Router();
  router.use((req, res, next) => {
    // Las llamadas a la API siguen su camino con las cabeceras de la API.
    if (API.test(req.path) || !['GET', 'HEAD'].includes(req.method)) return next('router');
    security(req, res, next);
  });
  router.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)');
    // Es una versión de prueba: que no salga en los buscadores.
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Cache-Control', 'no-cache');
    next();
  });
  // La web de avisos es una página suelta: ni la app ni su sesión (D-287).
  router.get(/^\/avisos$/, (_req, res) => res.redirect('/avisos/'));
  router.get('/avisos/', (_req, res) =>
    res.sendFile(join(dir, 'avisos', 'index.html'), { cacheControl: false }),
  );
  router.use(
    express.static(dir, {
      index: false,
      cacheControl: false,
      setHeaders: (res, path) => {
        if (FINGERPRINTED.test(path.slice(dir.length)))
          res.setHeader('Cache-Control', `public, max-age=${YEAR_SECONDS}, immutable`);
      },
    }),
  );
  // Las pantallas las reparte la app; un archivo que falta es un 404, no una página.
  router.use((req, res, next) => {
    if (FINGERPRINTED.test(req.path)) return next('router');
    res.sendFile(index, { cacheControl: false });
  });
  return router;
}
