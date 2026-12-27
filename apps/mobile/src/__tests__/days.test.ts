import { parseLocalDateTime } from '@/features/messaging/ComposeSheets';
import { dayOf } from '@/shell/days';

test('ayer es el día anterior aunque ese día cambie la hora (R8B-07)', () => {
  // De todos los días del año: el que tenga 23 o 25 horas en la zona de esta máquina también entra.
  for (let i = 0; i < 366; i++) {
    const now = new Date(2026, 0, 1 + i, 9);
    const at = (days: number, hour: number, minute: number) =>
      dayOf(new Date(2026, 0, 1 + i + days, hour, minute).toISOString(), now);
    expect([at(0, 0, 0), at(-1, 0, 0), at(-2, 23, 59)]).toEqual(['today', 'yesterday', 'earlier']);
  }
});

test('un evento no admite horas imposibles (R8B-08)', () => {
  expect(parseLocalDateTime('27/12/2026 21:15')?.getMinutes()).toBe(15);
  for (const wrong of ['27/12/2026 21:75', '27/12/2026 24:00', '31/02/2027 10:00'])
    expect(parseLocalDateTime(wrong)).toBeNull();
});
