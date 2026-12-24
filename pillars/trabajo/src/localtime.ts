const TIME_ZONE = 'Europe/Madrid';
const calendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Día del calendario (`AAAA-MM-DD`) en el reloj de las empresas, desplazado los días que se pidan. */
export function workDay(now: Date, plusDays = 0): string {
  const today = calendar.format(now);
  if (!plusDays) return today;
  const date = new Date(`${today}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + plusDays);
  return date.toISOString().slice(0, 10);
}
