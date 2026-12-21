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
