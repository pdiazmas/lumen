import { perHour } from '../http/routes';

/** Mover dinero es poco frecuente: un límite bajo frena pruebas automáticas y errores en bucle. */
export const MONEY_THROTTLE = perHour(60);
