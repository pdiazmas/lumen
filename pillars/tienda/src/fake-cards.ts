import { randomUUID } from 'node:crypto';
import type { CardProcessor, CardState } from './cards';

/**
 * Cobros simulados para desarrollo y pruebas: autoriza al momento, sin tarjeta ni página, y solo recuerda
 * mientras el servidor está en marcha.
 */
export class FakeCardProcessor implements CardProcessor {
  private readonly sessions = new Map<string, CardState>();
  /** Lo devuelto y lo ingresado, por su clave. */
  readonly refunds = new Map<string, number>();
  readonly transfers = new Map<string, { accountRef: string; amountCents: number }>();
  readonly accounts = new Map<string, { ready: boolean }>();

  /** Cómo queda lo que se abre a partir de ahora: `abierta` es quien cierra la página sin pagar. */
  constructor(public outcome: 'autorizada' | 'abierta' = 'autorizada') {}

  async open({ back }: Parameters<CardProcessor['open']>[0]) {
    const sessionRef = `fake_${randomUUID()}`;
    if (this.outcome === 'autorizada') {
      this.sessions.set(sessionRef, { status: 'autorizada', intentRef: sessionRef });
      return { sessionRef, url: null };
    }
    const url = `https://pago.invalid${back.path}`;
    this.sessions.set(sessionRef, { status: 'abierta', url });
    return { sessionRef, url };
  }

  /** Quien compra acaba lo que dejó abierto en la página. */
  pay() {
    for (const [ref, { status }] of this.sessions)
      if (status === 'abierta') this.sessions.set(ref, { status: 'autorizada', intentRef: ref });
  }

  async look(sessionRef: string): Promise<CardState> {
    return this.sessions.get(sessionRef) ?? { status: 'cerrada' };
  }

  async capture(intentRef: string) {
    this.sessions.set(intentRef, { status: 'cobrada', chargeRef: intentRef });
    return intentRef;
  }

  async release(sessionRef: string) {
    this.sessions.set(sessionRef, { status: 'cerrada' });
  }

  async refund({ key, amountCents }: Parameters<CardProcessor['refund']>[0]) {
    this.refunds.set(key, amountCents);
  }

  async transfer({ key, accountRef, amountCents }: Parameters<CardProcessor['transfer']>[0]) {
    this.transfers.set(key, { accountRef, amountCents });
  }

  async createAccount({ ownerId }: { ownerId: string }) {
    const accountRef = `fake_${ownerId}`;
    this.accounts.set(accountRef, { ready: true });
    return accountRef;
  }

  async accountUrl() {
    return null;
  }

  /** Tras reiniciar no recuerda la cuenta: cuenta como lista. */
  async isReady(accountRef: string) {
    return this.accounts.get(accountRef)?.ready ?? true;
  }
}
