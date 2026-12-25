interface Entry {
  okAt: Date | null;
  failedAt: Date | null;
  ms: number | null;
}

/** Cuándo salió bien y cuándo falló por última vez cada cosa de una clase, desde el arranque. */
export class Outcomes {
  private readonly known = new Map<string, Entry>();

  /** Que se sepa que existe aunque aún no haya pasado. */
  expect(name: string): Entry {
    const entry = this.known.get(name) ?? { okAt: null, failedAt: null, ms: null };
    this.known.set(name, entry);
    return entry;
  }

  ok(name: string, ms: number | null = null): void {
    Object.assign(this.expect(name), { okAt: new Date(), ms });
  }

  failed(name: string): void {
    this.expect(name).failedAt = new Date();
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
      failing: failedAt !== null && (okAt === null || failedAt > okAt),
      ms,
    }));
  }
}

export const taskOutcomes = new Outcomes();
export const messageOutcomes = new Outcomes();
