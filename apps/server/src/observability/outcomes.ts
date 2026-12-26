import type { Staff } from '@lumen/staff';
import { Logger } from '@nestjs/common';
import { safeError } from '../security/logging';

const logger = new Logger('Estado');

interface Entry {
  okAt: Date | null;
  failedAt: Date | null;
  ms: number | null;
}

const isFailing = ({ okAt, failedAt }: Pick<Entry, 'okAt' | 'failedAt'>) =>
  failedAt !== null && (okAt === null || failedAt > okAt);

/** Cuándo salió bien y cuándo falló por última vez cada cosa de una clase, desde el arranque. */
export class Outcomes {
  private readonly known = new Map<string, Entry>();
  /** Alguien quiere saber cuándo se avería algo y cuándo se arregla; también la primera vez que va bien. */
  onTurn?: (name: string, entry: Entry) => void;

  private note(name: string, change: Partial<Entry>): void {
    const entry = this.expect(name);
    const before = isFailing(entry);
    const first = !entry.okAt && !!change.okAt;
    Object.assign(entry, change);
    if (first || isFailing(entry) !== before) this.onTurn?.(name, entry);
  }

  /** Que se sepa que existe aunque aún no haya pasado. */
  expect(name: string): Entry {
    const entry = this.known.get(name) ?? { okAt: null, failedAt: null, ms: null };
    this.known.set(name, entry);
    return entry;
  }

  ok(name: string, ms: number | null = null): void {
    this.note(name, { okAt: new Date(), ms });
  }

  failed(name: string): void {
    this.note(name, { failedAt: new Date() });
  }

  /** Deja de hacerse, de momento: su último fallo ya no dice nada. */
  idle(name: string): void {
    this.expect(name).failedAt = null;
  }

  list() {
    return [...this.known].map(([name, { okAt, failedAt, ms }]) => ({
      name,
      okAt: okAt?.toISOString() ?? null,
      failedAt: failedAt?.toISOString() ?? null,
      failing: isFailing({ okAt, failedAt }),
      ms,
    }));
  }
}

export const taskOutcomes = new Outcomes();
export const messageOutcomes = new Outcomes();

/**
 * Lo que estaba averiado al dormirse el servidor sigue saliendo averiado al despertar, hasta que
 * vuelva a ir bien (DOR-07). Con las tareas no hace falta: pasan todas al arrancar.
 */
export async function rememberOutcomes(outcomes: Outcomes, staff: Staff): Promise<void> {
  const warn = (error: unknown) =>
    logger.warn({ error: safeError(error) }, 'No se ha podido recordar qué estaba averiado');
  // De lo que ya no se usa, como un proveedor que se ha quitado, no hay nada que recordar.
  const used = new Set(outcomes.list().map(({ name }) => name));
  const outages = await staff.outages.list().catch((error: unknown) => (warn(error), []));
  for (const { name, since } of outages)
    if (used.has(name)) outcomes.expect(name).failedAt ??= since;
  // De uno en uno: si no, el arreglo podría escribirse antes que la avería (RED10-08).
  let last = Promise.resolve();
  outcomes.onTurn = (name, entry) => {
    last = last
      .then(() =>
        isFailing(entry) ? staff.outages.open(name, entry.failedAt!) : staff.outages.close(name),
      )
      .catch(warn);
  };
}
