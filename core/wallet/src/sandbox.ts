import type { BankingProvider } from '@lumen/contracts';
import { randomInt, randomUUID } from 'node:crypto';

/** Entidad y oficina que no existen: los IBAN del banco simulado no son de ningún banco real. */
const BANK = '9999';
const BRANCH = '0001';
const ACCOUNT_DIGITS = 10;
const CONTROL_WEIGHTS = [1, 2, 4, 8, 5, 10, 9, 7, 3, 6];
/** «ES00» en cifras, como pide el cálculo del IBAN (ISO 13616). */
const COUNTRY_AS_DIGITS = '142800';

/** Dígito de control de una cuenta española sobre diez cifras. */
function controlDigit(digits: string): number {
  const sum = [...digits].reduce((acc, d, i) => acc + Number(d) * CONTROL_WEIGHTS[i]!, 0);
  const rest = 11 - (sum % 11);
  if (rest === 11) return 0;
  return rest === 10 ? 1 : rest;
}

/** IBAN español con sus dígitos de control bien calculados, para un número de cuenta de diez cifras. */
export function sandboxIban(account: string): string {
  const control = `${controlDigit(`00${BANK}${BRANCH}`)}${controlDigit(account)}`;
  const bban = `${BANK}${BRANCH}${control}${account}`;
  const check = 98n - (BigInt(`${bban}${COUNTRY_AS_DIGITS}`) % 97n);
  return `ES${String(check).padStart(2, '0')}${bban}`;
}

/** Comprueba los dígitos de control de un IBAN (módulo 97). */
export function isValidIban(iban: string): boolean {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  const moved = `${iban.slice(4)}${iban.slice(0, 4)}`;
  const digits = [...moved].map((c) => (c >= 'A' ? String(c.charCodeAt(0) - 55) : c)).join('');
  return BigInt(digits) % 97n === 1n;
}

/** Prefijo que no pertenece a ninguna red de tarjetas: los números simulados no son de nadie. */
const CARD_PREFIX = '999999';
const CARD_BODY_DIGITS = 9n;
const CARD_REF = 'sandbox:card:';

/** Dígito de control de Luhn para un número de tarjeta sin él. */
function luhnDigit(digits: string): number {
  const sum = [...digits].reverse().reduce((acc, d, i) => {
    const doubled = Number(d) * (i % 2 === 0 ? 2 : 1);
    return acc + (doubled > 9 ? doubled - 9 : doubled);
  }, 0);
  return (10 - (sum % 10)) % 10;
}

/**
 * Número y código de una tarjeta simulada. Salen de su referencia, así que no hace falta guardarlos
 * en ningún sitio. No es criptografía ni lo necesita: no son tarjetas reales.
 */
export function sandboxCardSecrets(cardRef: string): { pan: string; cvv: string } {
  const seed = BigInt(`0x${cardRef.slice(CARD_REF.length).replaceAll('-', '')}`);
  const range = 10n ** CARD_BODY_DIGITS;
  const body = `${CARD_PREFIX}${String(seed % range).padStart(Number(CARD_BODY_DIGITS), '0')}`;
  return {
    pan: `${body}${luhnDigit(body)}`,
    cvv: String((seed / range) % 1000n).padStart(3, '0'),
  };
}

/**
 * Banco simulado (STACK.md, coste cero): abre cuentas con un IBAN inventado y acepta todas las
 * transferencias sin mover dinero real. El libro contable es el de la Cartera. El adaptador de la
 * entidad socia real lo sustituirá cuando haya acuerdo.
 */
export class SandboxBank implements BankingProvider {
  readonly sandbox = true;

  async openAccount(userRef: string) {
    const account = String(randomInt(10 ** ACCOUNT_DIGITS)).padStart(ACCOUNT_DIGITS, '0');
    return { accountRef: `sandbox:${userRef}`, iban: sandboxIban(account) };
  }

  /** La referencia sale de la clave: repetir la operación devuelve la misma. */
  async transfer({ idempotencyKey }: { idempotencyKey: string }) {
    return { transferRef: `sandbox:${idempotencyKey}` };
  }

  async issueCard() {
    const cardRef = `${CARD_REF}${randomUUID()}`;
    return { cardRef, last4: sandboxCardSecrets(cardRef).pan.slice(-4) };
  }

  async cardSecrets(cardRef: string) {
    return sandboxCardSecrets(cardRef);
  }
}
