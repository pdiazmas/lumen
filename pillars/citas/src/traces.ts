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
/** Lo gastado de los topes: lo que tarda en volver el más largo. */
const SPENT_MS = 7 * DAY_MS;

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

/** Cuándo gastó cada uno de los topes, en ISO. */
export interface Spent {
  likes: string[];
  superlikes: string[];
}

/** De una cuenta borrada: lo justo para que volver no sirva para esquivar a nadie. */
export interface Departed {
  /** Hasta cuándo sigue retirado su perfil, en ISO. Un número de teléfono puede cambiar de manos. */
  removedUntil: string | null;
  separated: Separated[];
  former: Former | null;
}

/** Se guarda bajo cada uno de sus contactos: volver con uno no gasta lo que hay bajo los demás. */
interface Stored extends Departed {
  /** Todos los que se le conocen. */
  contacts: string[];
  /** Las cuentas que lo dejaron: a ellas mismas no se les aplica, que están a medio borrar. */
  accounts?: string[];
}

/** Lo gastado de los topes va aparte: caduca mucho antes. */
interface StoredSpent {
  spent: Spent;
  accounts: string[];
}

const purpose = (key: string) => `citas.trace:${key}`;
const spentKeys = (contacts: string[]) => contacts.map((contact) => `topes:${contact}`);
const later = (a: string | null, b: string | null) => ((a ?? '') > (b ?? '') ? a : b);
const isWorthKeeping = ({ removedUntil, separated }: Departed) =>
  !!removedUntil || separated.length > 0;
const all = <T>(lists: T[][]) => [...new Set(lists.flat())];

/** Suma lo que dejaron varias bajas: irse dos veces no borra lo de la primera. */
const merge = (parts: Departed[]): Departed => ({
  removedUntil: parts.reduce<string | null>((until, one) => later(until, one.removedUntil), null),
  separated: [
    ...new Map(parts.flatMap((one) => one.separated).map((s) => [s.accountId, s])).values(),
  ],
  former: parts.reduce<Former | null>((last, one) => one.former ?? last, null),
});

const mergeSpent = (parts: Spent[]): Spent => ({
  likes: all(parts.map((one) => one.likes)),
  superlikes: all(parts.map((one) => one.superlikes)),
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

  async leaveAccount(accountId: string, contacts: string[], departed: Departed): Promise<void> {
    const left = { ...departed, contacts, accounts: [accountId] };
    await this.ctx.db.transaction((tx) => this.add(tx, contacts, left, this.departedUntil()));
  }

  /** Lo que gastó de los topes: con otra cuenta no empieza de cero (FIN-03). */
  async leaveSpent(accountId: string, contacts: string[], spent: Spent): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      const before = (await this.find<StoredSpent>(tx, spentKeys(contacts))).map((t) => t.value);
      const whole: StoredSpent = {
        spent: mergeSpent([...before.map((one) => one.spent), spent]),
        accounts: all([...before.map((one) => one.accounts), [accountId]]),
      };
      if (!whole.spent.likes.length && !whole.spent.superlikes.length) return;
      for (const key of new Set(spentKeys(contacts)))
        await this.store(tx, key, whole, this.after(SPENT_MS));
    });
  }

  /** Lo que gastó con otra cuenta quien tiene estos contactos. */
  async spentBefore(accountId: string, contacts: string[]): Promise<Spent | null> {
    const keys = spentKeys(contacts);
    const found = (await this.find<StoredSpent>(this.ctx.db, keys)).filter(
      ({ value }) => !value.accounts.includes(accountId),
    );
    return found.length ? mergeSpent(found.map(({ value }) => value.spent)) : null;
  }

  async forgetSpent(contacts: string[], db: CitasDb): Promise<void> {
    await this.forget(spentKeys(contacts), db);
  }

  /** Suma algo a lo que ya se recordaba de quien tenía estos contactos. */
  private async add(tx: CitasDb, contacts: string[], left: Stored, until: Date): Promise<void> {
    const before = await this.find<Stored>(tx, contacts);
    const parts = [...before.map(({ value }) => value), left];
    const whole: Stored = {
      ...merge(parts),
      contacts: all(parts.map((one) => one.contacts)),
      accounts: all(parts.map((one) => one.accounts ?? [])),
    };
    if (!isWorthKeeping(whole)) return;
    const last = Math.max(until.getTime(), ...before.map((trace) => trace.until.getTime()));
    for (const contact of new Set(contacts)) await this.store(tx, contact, whole, new Date(last));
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
      const found = (await this.find<Stored>(tx, contacts)).filter(
        ({ value }) => !value.accounts?.includes(accountId),
      );
      if (!found.length) return;
      const pending = await apply(tx, merge(found.map(({ value }) => value)));
      // Solo los suyos: con otro de los que tenía podría volver en otra cuenta, y ha de encontrarlo.
      await this.forget(contacts, tx);
      const until = new Date(Math.max(...found.map((trace) => trace.until.getTime())));
      const mine = { accountId, contacts: all([contacts, ...found.map((f) => f.value.contacts)]) };
      for (const other of pending)
        await this.add(
          tx,
          other.contacts,
          { removedUntil: null, separated: [mine], former: null, contacts: other.contacts },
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

  private async store(db: CitasDb, key: string, value: Former | Stored | StoredSpent, until: Date) {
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
