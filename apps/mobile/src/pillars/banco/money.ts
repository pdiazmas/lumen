import { MONEY_MAX_CENTS } from '@lumen/contracts';
import { randomUUID } from 'expo-crypto';
import { euroCents } from '@/shell/euroCents';

/**
 * Céntimos de un importe escrito a mano, o `null` si no lo es o se pasa del tope de una operación.
 * Admite miles con punto («1.500») y decimales con coma o punto.
 */
export function parseAmount(text: string): number | null {
  const cents = euroCents(text);
  return cents && cents <= MONEY_MAX_CENTS ? cents : null;
}

/** A medio escribir: «0», «0,0» o «12,». Todavía no es un error. */
const UNFINISHED = /^(?:0*(?:[.,]0?)?|\d+[.,])$/;

/** Lo escrito ya no puede ser un importe válido, por la forma o por pasarse del tope. */
export const isWrongAmount = (text: string) =>
  !UNFINISHED.test(text.trim()) && parseAmount(text) === null;

const IBAN_VISIBLE = 4;

/** IBAN con el centro oculto, como en la tarjeta del saldo: «ES12 •••• 4417». */
export const maskIban = (iban: string) =>
  `${iban.slice(0, IBAN_VISIBLE)} •••• ${iban.slice(-IBAN_VISIBLE)}`;

const IBAN_GROUP = /(.{4})(?=.)/g;
/** IBAN en grupos de cuatro, como se lee en un recibo. */
export const formatIban = (iban: string) => iban.replace(/\s+/g, '').replace(IBAN_GROUP, '$1 ');

const BANK_DAY = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Madrid',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});
/** El día en hora peninsular, como lo cuenta el servidor: `[mes, día, año]`. */
const bankDate = (now: Date) => BANK_DAY.format(now).split('/').map(Number);

/** El mes `AAAA-MM` en hora peninsular, tantos meses antes del actual. */
export function monthsAgo(count: number, now = new Date()): string {
  const [month, , year] = bankDate(now);
  return new Date(Date.UTC(year!, month! - 1 - count, 1)).toISOString().slice(0, 7);
}

/** El día `AAAA-MM-DD` en hora peninsular, tantos días después de hoy. */
export function bankDayFromToday(days: number, now = new Date()): string {
  const [month, day, year] = bankDate(now);
  return new Date(Date.UTC(year!, month! - 1, day! + days)).toISOString().slice(0, 10);
}

/** Clave de una operación de dinero: se crea una vez y se repite en los reintentos. */
export const newOperationKey = () => randomUUID();
