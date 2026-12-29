import { readFileSync } from 'node:fs';
import { EnvSchema, loadConfig, unknownVariables } from './config';

const base = {
  NODE_ENV: 'test',
  CITAS_DATABASE_URL: 'postgres://lumen@localhost:5432/lumen_citas',
};
const key = (bytes: number) => Buffer.alloc(bytes, 7).toString('base64');
const identity = {
  IDENTITY_DATABASE_URL: 'postgres://lumen@localhost:5432/lumen_identity',
  IDENTITY_MASTER_KEY: key(32),
};

describe('recuperar la cuenta con el documento (NUC-14)', () => {
  test('con la verificación simulada, solo en desarrollo: nunca en un servidor de internet', () => {
    const open = (NODE_ENV: string) =>
      loadConfig({ ...identity, NODE_ENV, DEV_OUTBOX_KEY: 'clave-de-prueba-del-buzon-1234' })
        .identity?.recoveryOpen;
    expect(open('development')).toBe(true);
    expect(open('preview')).toBe(false);
  });
});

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
      IDENTITY_MASTER_KEY: key(32),
      CITAS_MASTER_KEY: key(32),
      STAFF_MASTER_KEY: key(32),
    });
    expect(config.ledger?.databaseUrl).toBe(
      'postgres://lumen:clave@db.example/lumen_ledger?sslmode=require',
    );
    expect(config.social?.databaseUrl).toBe('postgres://lumen@aparte.example/social');
  });

  test('una dirección mal pegada dice qué variable es, sin enseñar la contraseña (VIG-02)', () => {
    for (const url of ["psql 'postgres://ana:SECRETO@db.example/x'", 'https://SECRETO.example']) {
      for (const name of ['DATABASE_SERVER_URL', 'SOCIAL_DATABASE_URL']) {
        const load = () => loadConfig({ ...identity, NODE_ENV: 'test', [name]: url });
        expect(load).toThrow(name);
        expect(load).not.toThrow('SECRETO');
      }
    }
  });
});

describe('versión de prueba alojada', () => {
  test('no arranca con el buzón de códigos abierto a internet', () => {
    const preview = { ...identity, NODE_ENV: 'preview' };
    expect(() => loadConfig(preview)).toThrow('Falta DEV_OUTBOX_KEY');
    const config = loadConfig({ ...preview, DEV_OUTBOX_KEY: 'k'.repeat(32) });
    expect(config.devOutbox).toEqual({ key: 'k'.repeat(32) });
  });

  test('en producción y en pruebas no hay buzón, aunque se dé una clave', () => {
    for (const NODE_ENV of ['production', 'test'])
      expect(
        loadConfig({ ...identity, NODE_ENV, DEV_OUTBOX_KEY: 'k'.repeat(32) }).devOutbox,
      ).toBeUndefined();
  });
});

describe('configuración a medias (DES-02)', () => {
  test('en internet no arranca sin cuentas: diría que está bien estando vacío', () => {
    for (const NODE_ENV of ['production', 'preview'])
      expect(() => loadConfig({ NODE_ENV, DEV_OUTBOX_KEY: 'k'.repeat(32) })).toThrow(
        'Faltan IDENTITY_DATABASE_URL',
      );
    expect(loadConfig({ NODE_ENV: 'test' }).identity).toBeUndefined();
  });

  test('un servicio a medio configurar no arranca y dice qué falta', () => {
    const parts = {
      IDENTITY_MASTER_KEY: { IDENTITY_DATABASE_URL: identity.IDENTITY_DATABASE_URL },
      LIVEKIT_API_SECRET: { LIVEKIT_URL: 'wss://llamadas.example', LIVEKIT_API_KEY: 'clave' },
      S3_SECRET_KEY: { S3_BUCKET: 'lumen', S3_ENDPOINT: 'https://a.example', S3_ACCESS_KEY: 'a' },
    };
    for (const [missing, env] of Object.entries(parts))
      expect(() => loadConfig({ NODE_ENV: 'test', ...env })).toThrow(missing);
    // .env.example trae las credenciales de S3 sin dirección: en local se guarda en una carpeta.
    expect(loadConfig({ NODE_ENV: 'test', S3_ACCESS_KEY: 'a', S3_SECRET_KEY: 'b' }).s3).toBe(
      undefined,
    );
  });

  test('la IP del cliente solo se acepta de los proxies propios (SEG-92)', () => {
    const TRUST_PROXY_HOPS = '3';
    expect(loadConfig({ NODE_ENV: 'development', TRUST_PROXY_HOPS }).trustedProxies).toBe(0);
    const preview = { ...identity, NODE_ENV: 'preview', DEV_OUTBOX_KEY: 'k'.repeat(32) };
    expect(loadConfig(preview).trustedProxies).toBe(1);
    expect(loadConfig({ ...preview, TRUST_PROXY_HOPS }).trustedProxies).toBe(3);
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
        IDENTITY_MASTER_KEY: key(32),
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

describe('variables de docker-compose.yml (DES-03)', () => {
  /** Las que el entorno de compose no necesita: van fijas o solo valen sin contenedores. */
  const FIXED = [
    'DATABASE_SERVER_URL',
    'WEB_DIR',
    'RENDER_EXTERNAL_URL',
    'DEV_BLOB_DIR',
    'S3_REGION',
    'BODY_LIMIT',
    'KYC_FAKE_OUTCOME',
    'DEV_OUTBOX_KEY',
  ];

  test('todas las que lee el servidor le llegan: una olvidada se ignoraría sin aviso', () => {
    const compose = readFileSync(`${__dirname}/../../../docker-compose.yml`, 'utf8');
    const missing = Object.keys(EnvSchema.shape).filter(
      (name) => !FIXED.includes(name) && !new RegExp(`^ {6}${name}:`, 'm').test(compose),
    );
    expect(missing).toEqual([]);
  });
});

describe('variables vacías o mal escritas', () => {
  test('vacía vale lo mismo que ausente: no quita la espera de Banco ni impide arrancar (VIG-03)', () => {
    const env = {
      ...identity,
      NODE_ENV: 'test',
      LEDGER_DATABASE_URL: 'postgres://lumen@localhost:5432/lumen_ledger',
    };
    const empty = Object.fromEntries(
      Object.keys(EnvSchema.shape)
        .filter((name) => !(name in env))
        .map((name) => [name, ' ']),
    );
    expect(loadConfig({ ...env, ...empty })).toEqual(loadConfig(env));
    expect(loadConfig({ ...env, BANK_EXTERIOR_WAIT_DAYS: '0' }).ledger?.exteriorWaitDays).toBe(0);
  });

  test('una de las nuestras que nadie lee se dice', () => {
    const wrong = ['STAFF_DUAL_CONTROLL', 'CONFIRM_SENSITIV', 'SOCIAL_DATABASE_ULR'];
    const env = Object.fromEntries([...wrong, 'S3_BUCKET', 'PATH'].map((name) => [name, 'a']));
    expect(unknownVariables(env)).toEqual(wrong);
  });
});

describe('cobros con tarjeta de la Tienda (D-297)', () => {
  const load = (
    NODE_ENV: string,
    STRIPE_SECRET_KEY: string,
    PUBLIC_URL = 'https://lumen.example',
  ) =>
    loadConfig({
      ...identity,
      NODE_ENV,
      STRIPE_SECRET_KEY,
      PUBLIC_URL,
      DEV_OUTBOX_KEY: 'clave-de-prueba-del-buzon-1234',
    }).stripe;

  test('la clave real solo vale en producción, y la de pruebas fuera de ella', () => {
    expect(load('preview', 'sk_test_abc')).toEqual({
      secretKey: 'sk_test_abc',
      publicUrl: 'https://lumen.example',
    });
    expect(load('production', 'rk_live_abc')).toBeDefined();
    expect(() => load('preview', 'sk_live_abc')).toThrow('STRIPE_SECRET_KEY');
    expect(() => load('production', 'sk_test_abc')).toThrow('STRIPE_SECRET_KEY');
    expect(() => load('development', 'sk_test_abc', '')).toThrow('PUBLIC_URL');
  });
});

test('la cuenta de revisión de las tiendas va entera o no va (D-298)', () => {
  const load = (extra: Record<string, string>) =>
    loadConfig({ ...identity, NODE_ENV: 'development', ...extra }).identity?.reviewer;
  expect(load({})).toBeUndefined();
  expect(load({ REVIEW_EMAIL: 'Revision@lumen.example', REVIEW_CODE: '135790' })).toEqual({
    email: 'revision@lumen.example',
    code: '135790',
  });
  expect(() => load({ REVIEW_EMAIL: 'revision@lumen.example' })).toThrow('REVIEW_CODE');
  expect(() => load({ REVIEW_EMAIL: 'revision@lumen.example', REVIEW_CODE: '12' })).toThrow();
});
