import { workDay } from '@lumen/contracts';

/**
 * El día de las empresas, `AAAA-MM-DD`, tantos días después de hoy. No es el del móvil: de viaje o en
 * Canarias, la app ofrecería firmar, renunciar o pagar cuando el servidor ya no lo acepta.
 */
export const workToday = (days = 0) => workDay(new Date(), days);
