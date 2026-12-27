/** El reloj de las empresas: un turno es de su día allí, mire quien mire y desde donde mire. */
const calendar = new Intl.DateTimeFormat('en', {
  timeZone: 'Europe/Madrid',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Día del calendario (`AAAA-MM-DD`) en ese reloj, desplazado los días que se pidan. */
export function workDay(now: Date, plusDays = 0): string {
  const parts = new Map(calendar.formatToParts(now).map(({ type, value }) => [type, value]));
  const date = new Date(`${parts.get('year')}-${parts.get('month')}-${parts.get('day')}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + plusDays);
  return date.toISOString().slice(0, 10);
}
