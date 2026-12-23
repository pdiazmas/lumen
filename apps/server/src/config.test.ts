import { loadConfig } from './config';

const base = {
  NODE_ENV: 'test',
  CITAS_DATABASE_URL: 'postgres://lumen@localhost:5432/lumen_citas',
};
const key = (bytes: number) => Buffer.alloc(bytes, 7).toString('base64');

describe('clave maestra de Citas (SEC-15, SEC-16)', () => {
  test('Citas no arranca sin su clave ni con una de tamaño incorrecto', () => {
    expect(() => loadConfig(base)).toThrow('Falta CITAS_MASTER_KEY');
    expect(() => loadConfig({ ...base, CITAS_MASTER_KEY: key(16) })).toThrow('32 bytes');
  });

  test('con una clave de 32 bytes queda lista para derivar las del pilar', () => {
    const config = loadConfig({ ...base, CITAS_MASTER_KEY: key(32) });
    expect(config.citas?.masterKey).toHaveLength(32);
    expect(loadConfig({ NODE_ENV: 'test' }).citas).toBeUndefined();
  });
});

describe('panel interno del personal (SEC-21)', () => {
  const staff = {
    NODE_ENV: 'test',
    STAFF_DATABASE_URL: 'postgres://lumen@localhost:5432/lumen_staff',
  };

  test('no arranca sin su clave maestra ni sin la moderación', () => {
    expect(() => loadConfig(staff)).toThrow('Falta STAFF_MASTER_KEY');
    expect(() => loadConfig({ ...staff, STAFF_MASTER_KEY: key(32) })).toThrow('moderación');
  });

  test('con clave y moderación, usa los orígenes propios del panel', () => {
    const config = loadConfig({
      ...staff,
      STAFF_MASTER_KEY: key(32),
      MODERATION_DATABASE_URL: 'postgres://lumen@localhost:5432/lumen_moderation',
    });
    expect(config.staff?.masterKey).toHaveLength(32);
    expect(config.staff?.webauthn.origins).toEqual(['http://localhost:3001']);
    expect(loadConfig({ NODE_ENV: 'test' }).staff).toBeUndefined();
  });
});

describe('acceso seguro de empresa (EMP-09)', () => {
  const trabajo = { NODE_ENV: 'test', TRABAJO_DATABASE_URL: 'postgres://lumen@localhost/trabajo' };

  test('fuera de producción la passkey no es obligatoria salvo que se pida', () => {
    expect(loadConfig(trabajo).trabajo?.employerPasskeyRequired).toBe(false);
    expect(
      loadConfig({ ...trabajo, EMPLOYER_PASSKEY_REQUIRED: 'true' }).trabajo
        ?.employerPasskeyRequired,
    ).toBe(true);
  });
});

describe('bases de datos por módulo (NFR-08)', () => {
  test('una sola dirección da a cada módulo su base, y la propia de un módulo manda', () => {
    const config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_SERVER_URL: 'postgres://lumen:clave@db.example/otra?sslmode=require',
      SOCIAL_DATABASE_URL: 'postgres://lumen@aparte.example/social',
      CITAS_MASTER_KEY: key(32),
      STAFF_MASTER_KEY: key(32),
    });
    expect(config.ledger?.databaseUrl).toBe(
      'postgres://lumen:clave@db.example/lumen_ledger?sslmode=require',
    );
    expect(config.social?.databaseUrl).toBe('postgres://lumen@aparte.example/social');
  });
});

describe('versión de prueba alojada', () => {
  test('no arranca con el buzón de códigos abierto a internet', () => {
    expect(() => loadConfig({ NODE_ENV: 'preview' })).toThrow('Falta DEV_OUTBOX_KEY');
    const config = loadConfig({ NODE_ENV: 'preview', DEV_OUTBOX_KEY: 'k'.repeat(32) });
    expect(config.devOutbox).toEqual({ key: 'k'.repeat(32) });
  });

  test('en producción y en pruebas no hay buzón, aunque se dé una clave', () => {
    for (const NODE_ENV of ['production', 'test'])
      expect(loadConfig({ NODE_ENV, DEV_OUTBOX_KEY: 'k'.repeat(32) }).devOutbox).toBeUndefined();
  });
});
