import { LumenError } from '@lumen/contracts';
import { LAIA, MARTA, POL, UNTIL_SHIFT, bank, join, later, signedShift, trabajo } from './harness';

/**
 * TRB-10-1. La Cartera comprueba a las dos personas ANTES de mirar si la clave ya se usó
 * (`PaymentService.pay` → `parties`), así que un reintento puede decir «no» a un pago ya hecho.
 */
it('un reintento rechazado no suelta un turno que la Cartera ya había pagado', async () => {
  const { id, company } = await signedShift();
  await join(company.id, POL, 'pol');
  later(UNTIL_SHIFT);
  // El dinero sale, pero la respuesta se pierde.
  bank.answerLost = true;
  await expect(trabajo().contracts.pay(LAIA, id)).rejects.toBeTruthy();
  bank.answerLost = false;
  // Marta bloquea a Laia o cierra su cuenta: el reintento recibe un «no encontrado».
  bank.refusal = new LumenError('NOT_FOUND');
  await trabajo()
    .contracts.pay(LAIA, id)
    .catch(() => undefined);
  bank.refusal = null;
  later(3 * 60_000);
  await trabajo().contracts.settlePayments();
  await trabajo().contracts.pay(POL, id);
  // El turno se ha cobrado una vez, y consta pagado.
  expect(bank.paid).toMatchObject([{ payerId: LAIA, to: MARTA }]);
  expect((await trabajo().contracts.listMine(MARTA))[0]!.paidAt).toBeTruthy();
});
