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

describe('valores pegados desde la web de un proveedor', () => {
  const s3 = {
    NODE_ENV: 'test',
    S3_ENDPOINT: '"https://archivos.example"',
    S3_BUCKET: 'lumen',
    S3_ACCESS_KEY: ' “clave”\n',
    S3_SECRET_KEY: "'secreto'",
  };

  test('se quitan comillas, espacios y saltos de línea de los extremos', () => {
    expect(loadConfig(s3).s3).toMatchObject({
      endpoint: 'https://archivos.example',
      accessKeyId: 'clave',
      secretAccessKey: 'secreto',
    });
    const server = '"postgres://lumen@db.example/x"\n';
    expect(
      loadConfig({
        NODE_ENV: 'test',
        DATABASE_SERVER_URL: server,
        CITAS_MASTER_KEY: key(32),
        STAFF_MASTER_KEY: key(32),
      }).social?.databaseUrl,
    ).toBe('postgres://lumen@db.example/lumen_social');
  });

  test('una clave tapada con puntitos se rechaza diciendo cuál es, sin enseñarla', () => {
    expect(() => loadConfig({ ...s3, S3_SECRET_KEY: '••••' })).toThrow('S3_SECRET_KEY');
    expect(() => loadConfig({ ...s3, S3_SECRET_KEY: '••••' })).not.toThrow('••••');
  });
});

describe('envío de códigos por email y SMS (NUC-01)', () => {
  test('sin proveedor no hay envío, y a medio configurar no arranca', () => {
    const base = { NODE_ENV: 'test' };
    expect(loadConfig({ ...base, EMAIL_FROM: '' })).toMatchObject({
      email: undefined,
      sms: undefined,
    });
    expect(() => loadConfig({ ...base, BREVO_API_KEY: 'clave' })).toThrow('EMAIL_FROM');
    expect(() => loadConfig({ ...base, TWILIO_FROM: '+34600000000' })).toThrow('TWILIO_AUTH_TOKEN');
  });
});
