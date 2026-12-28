import { perHour } from '../http/routes';

/** Mover dinero es poco frecuente: un límite bajo frena pruebas automáticas y errores en bucle. */
export const MONEY_THROTTLE = perHour(60);

/** Comprobar el nombre de un IBAN: suficiente para enviar, poco para ir probando nombres. */
export const CHECK_THROTTLE = perHour(30);
