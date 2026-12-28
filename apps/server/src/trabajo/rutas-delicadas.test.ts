import { CONFIRMED, NEEDED_PILLAR } from '../security/decorators';
import { TrabajoCompanyController } from './trabajo.controller';

/** Los guardianes se prueban aparte; aquí, que estas rutas los llevan puestos (TRB-5B-6). */
const { pay, offerCompany } = TrabajoCompanyController.prototype as unknown as Record<
  string,
  object
>;
const asksToConfirm = (route: object) =>
  (Reflect.getMetadata(CONFIRMED, route) as (() => boolean) | undefined)?.() ?? false;

test('pagar un turno y dar la empresa piden confirmar quién eres', () => {
  expect(asksToConfirm(pay!)).toBe(true);
  expect(asksToConfirm(offerCompany!)).toBe(true);
});

test('pagar un turno necesita Banco encendido', () => {
  expect(Reflect.getMetadata(NEEDED_PILLAR, pay!)).toBe('banco');
});
