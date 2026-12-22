import { MONEY_MAX_CENTS } from '@lumen/contracts';
import { randomUUID } from 'expo-crypto';

/** Euros con hasta dos decimales, con coma o punto: «12», «12,5», «12.50». */
const AMOUNT = /^(\d{1,5})(?:[.,](\d{1,2}))?$/;

/**
 * Céntimos de un importe escrito a mano, o `null` si no es un importe válido. Se calcula con
 * enteros: en dinero no se usa coma flotante (regla de Banco).
 */
export function parseAmount(text: string): number | null {
  const match = AMOUNT.exec(text.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return cents > 0 && cents <= MONEY_MAX_CENTS ? cents : null;
}

const IBAN_VISIBLE = 4;

/** IBAN con el centro oculto, como en la tarjeta del saldo: «ES12 •••• 4417». */
export const maskIban = (iban: string) =>
  `${iban.slice(0, IBAN_VISIBLE)} •••• ${iban.slice(-IBAN_VISIBLE)}`;

const IBAN_GROUP = /(.{4})(?=.)/g;
/** IBAN en grupos de cuatro, como se lee en un recibo. */
export const formatIban = (iban: string) => iban.replace(/\s+/g, '').replace(IBAN_GROUP, '$1 ');

/** El mes `AAAA-MM` (UTC, como lo cuenta el servidor) tantos meses antes del actual. */
export function monthsAgo(count: number, now = new Date()): string {
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - count, 1));
  return date.toISOString().slice(0, 7);
}

/** Clave de una operación de dinero: se crea una vez y se repite en los reintentos. */
export const newOperationKey = () => randomUUID();
