import type { NestExpressApplication } from '@nestjs/platform-express';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { loadConfig } from '../config';
import { createApp } from '../create-app';

describe('la app para el navegador', () => {
  let app: NestExpressApplication;
  let dir: string;
  const get = (path: string) => request(app.getHttpServer()).get(path);

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'lumen-web-'));
    mkdirSync(join(dir, '_expo'));
    writeFileSync(join(dir, 'index.html'), '<div id="root"></div>');
    writeFileSync(join(dir, '_expo', 'entry-abc.js'), 'void 0');
    mkdirSync(join(dir, 'avisos'));
    writeFileSync(join(dir, 'avisos', 'index.html'), '<h1>avisos</h1>');
    app = await createApp({
      config: loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent', WEB_DIR: dir }),
    });
  });
  afterAll(async () => {
    await app.close();
    rmSync(dir, { recursive: true });
  });

  test('la portada y cualquier pantalla abren la app, sin guardarla ni salir en buscadores', async () => {
    for (const path of ['/', '/social/reels', '/u/marta']) {
      const page = await get(path).expect(200).expect('Content-Type', /html/);
      expect(page.text).toContain('id="root"');
      expect(page.headers['cache-control']).toBe('no-cache');
      expect(page.headers['x-robots-tag']).toContain('noindex');
      expect(page.headers['content-security-policy']).toContain("script-src 'self'");
      expect(page.headers['permissions-policy']).toContain('camera=(self)');
    }
  });

  test('la web de avisos es una página aparte, no una pantalla de la app (D-287)', async () => {
    const page = await get('/avisos/').expect(200).expect('Content-Type', /html/);
    expect(page.text).toBe('<h1>avisos</h1>');
    await get('/avisos').expect(302).expect('Location', '/avisos/');
  });

  test('lo que lleva huella se guarda un año, y si falta es un 404 y no la app', async () => {
    const script = await get('/_expo/entry-abc.js').expect(200);
    expect(script.headers['cache-control']).toContain('immutable');
    await get('/_expo/entry-vieja.js').expect(404);
  });

  test('la API sigue igual: su CSP, sin guardar y con sus 404', async () => {
    const health = await get('/v1/health').expect(200);
    expect(health.headers['cache-control']).toBe('no-store');
    expect(health.headers['content-security-policy']).toContain("default-src 'none'");
    const missing = await get('/v1/no-existe').expect(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
    await request(app.getHttpServer()).post('/social').expect(404);
  });

  test('sin la web compilada no arranca a medias', async () => {
    const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent', WEB_DIR: '/no/existe' });
    await expect(createApp({ config })).rejects.toThrow('WEB_DIR');
  });
});
