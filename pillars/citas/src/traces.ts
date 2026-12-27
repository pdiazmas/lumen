import type { Gender } from '@lumen/contracts';
import { and, gt, inArray, lt } from 'drizzle-orm';
import type { CitasContext, CitasDb } from './context';
import { traces } from './schema';
import { sealJson, unsealJson } from './sealing';

const DAY_MS = 24 * 3600_000;
/** Quien borra el perfil y lo rehace antes no cambia de edad ni de género. */
export const FIXED_MS = 30 * DAY_MS;
/** Quien borra la cuenta y vuelve con el mismo contacto conserva separaciones y retirada. */
const DEPARTED_MS = 365 * DAY_MS;

/** De un perfil borrado hace poco. */
export interface Former {
  birthDate: string;
  gender: Gender;
  /** La última vez que lo cambió, en ISO: borrar el perfil no da otro cambio. */
  genderChangedAt: string | null;
}

/** Alguien con quien no puede volver a cruzarse, y sus contactos por si también se va y vuelve. */
export interface Separated {
  accountId: string;
  contacts: string[];
}

/** De una cuenta borrada: lo justo para que volver no sirva para esquivar a nadie. */
export interface Departed {
  /** Hasta cuándo sigue retirado su perfil, en ISO. Un número de teléfono puede cambiar de manos. */
  removedUntil: string | null;
  separated: Separated[];
  former: Former | null;
}

/** Se guarda igual bajo cada uno de sus contactos, y así se olvidan todos a la vez. */
interface Stored extends Departed {
  contacts: string[];
}

const purpose = (key: string) => `citas.trace:${key}`;
const later = (a: string | null, b: string | null) => ((a ?? '') > (b ?? '') ? a : b);
const isWorthKeeping = ({ removedUntil, separated }: Departed) =>
  !!removedUntil || separated.length > 0;

/** Suma lo que dejaron varias bajas: irse dos veces no borra lo de la primera. */
const merge = (all: Departed[]): Departed => ({
  removedUntil: all.reduce<string | null>((until, one) => later(until, one.removedUntil), null),
  separated: [
    ...new Map(all.flatMap((one) => one.separated).map((s) => [s.accountId, s])).values(),
  ],
  former: all.reduce<Former | null>((last, one) => one.former ?? last, null),
});

/** Lo que se recuerda de quien se va, cifrado y con fecha de caducidad (CIT-24). */
export class TraceService {
  constructor(private readonly ctx: CitasContext) {}

  /** Cuándo deja de contar la retirada de una cuenta que se borra ahora. */
  departedUntil(): Date {
    return this.after(DEPARTED_MS);
  }

  async leaveProfile(tx: CitasDb, accountId: string, former: Former): Promise<void> {
    await this.store(tx, accountId, former, this.after(FIXED_MS));
  }

  /** La edad y el género del perfil que borró hace poco. */
  async former(accountId: string, db: CitasDb = this.ctx.db): Promise<Former | null> {
    const [found] = await this.find<Former>(db, [accountId]);
    return found?.value ?? null;
  }

  async leaveAccount(contacts: string[], departed: Departed): Promise<void> {
    await this.ctx.db.transaction((tx) => this.add(tx, contacts, departed, this.departedUntil()));
  }

  /** Suma algo a lo que ya se recordaba de quien tenía estos contactos. */
  private async add(tx: CitasDb, contacts: string[], departed: Departed, until: Date) {
    const before = await this.find<Stored>(tx, contacts);
    const whole = merge([...before.map(({ value }) => value), departed]);
    if (!isWorthKeeping(whole)) return;
    const everywhere = [...contacts, ...before.flatMap(({ value }) => value.contacts)];
    const last = Math.max(until.getTime(), ...before.map((trace) => trace.until.getTime()));
    await this.keep(tx, everywhere, whole, new Date(last));
  }

  /**
   * Lo que dejó una cuenta borrada que tenía alguno de estos contactos. `apply` lo pone en la cuenta
   * nueva y devuelve a quién aún no ha encontrado: pasa a recordarse con los contactos de esa otra
   * persona, para que sea ella quien se la encuentre ya separada al volver.
   */
  async comeBack(
    accountId: string,
    contacts: string[],
    apply: (tx: CitasDb, departed: Departed) => Promise<Separated[]>,
  ): Promise<void> {
    if (!(await this.find(this.ctx.db, contacts)).length) return;
    await this.ctx.db.transaction(async (tx) => {
      const found = await this.find<Stored>(tx, contacts);
      if (!found.length) return;
      const pending = await apply(tx, merge(found.map(({ value }) => value)));
      const everywhere = found.flatMap(({ value }) => value.contacts);
      await this.forget(everywhere, tx);
      const until = new Date(Math.max(...found.map((trace) => trace.until.getTime())));
      const mine = { accountId, contacts: [...new Set([...contacts, ...everywhere])] };
      for (const other of pending)
        await this.add(
          tx,
          other.contacts,
          { removedUntil: null, separated: [mine], former: null },
          until,
        );
    });
  }

  async forget(keys: string[], db: CitasDb = this.ctx.db): Promise<void> {
    if (keys.length) await db.delete(traces).where(inArray(traces.key, keys));
  }

  async purgeExpired(): Promise<void> {
    await this.ctx.db.delete(traces).where(lt(traces.until, this.ctx.clock.now()));
  }

  private after(ms: number): Date {
    return new Date(this.ctx.clock.now().getTime() + ms);
  }

  private async keep(tx: CitasDb, keys: string[], departed: Departed, until: Date) {
    const contacts = [...new Set(keys)];
    const stored: Stored = { ...departed, contacts };
    for (const contact of contacts) await this.store(tx, contact, stored, until);
  }

  private async store(db: CitasDb, key: string, value: Former | Stored, until: Date) {
    const sealed = sealJson(this.ctx.keys.field, purpose(key), value);
    await db
      .insert(traces)
      .values({ key, sealed, until })
      .onConflictDoUpdate({ target: traces.key, set: { sealed, until } });
  }

  private async find<T>(db: CitasDb, keys: string[]): Promise<{ value: T; until: Date }[]> {
    if (!keys.length) return [];
    const rows = await db
      .select()
      .from(traces)
      .where(and(inArray(traces.key, keys), gt(traces.until, this.ctx.clock.now())));
    return rows.map(({ key, sealed, until }) => ({
      value: unsealJson<T>(this.ctx.keys.field, purpose(key), sealed),
      until,
    }));
  }
}
