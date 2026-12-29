import { loadConfig } from '../config';
import { bootstrapIdentity } from './bootstrap';

const key = Buffer.alloc(32, 7).toString('base64');
const identity = {
  IDENTITY_DATABASE_URL: 'postgres://nadie@127.0.0.1:1/lumen',
  IDENTITY_MASTER_KEY: key,
};
const real = {
  DIDIT_API_KEY: 'clave-de-prueba',
  DIDIT_WORKFLOW_ID: '11111111-1111-4111-8111-111111111111',
  BREVO_API_KEY: 'clave-de-prueba',
  EMAIL_FROM: 'hola@lumen.example',
};
const start = (env: Record<string, string>) =>
  bootstrapIdentity({ ...loadConfig({ ...identity, ...env }), devOutbox: undefined });

/** En producción no hay buzón simulado, y tampoco puede haber nada más simulado (NUC-05). */
describe('producción no arranca con nada simulado', () => {
  test('dice todo lo que falta', async () => {
    await expect(start({ LUMEN_PILLARS: 'social,banco' })).rejects.toThrow(
      'falta la verificación de identidad, las compras, el envío de códigos.',
    );
  });

  test('la edición pública con Didit y correo pasa a conectar con su base', async () => {
    await expect(start({ LUMEN_PILLARS: 'social,citas', ...real })).rejects.not.toThrow('simulado');
  });
});
