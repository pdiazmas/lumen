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

/** De un perfil borrado, con la cuenta en marcha. */
export interface Former {
  birthDate: string;
  gender: Gender;
}

/** De una cuenta borrada: lo justo para que volver no sirva para esquivar a nadie. */
export interface Departed {
  removed: boolean;
  /** Con quién no puede volver a cruzarse: denuncias, matches deshechos y bloqueos. */
  separated: string[];
}

const purpose = (key: string) => `citas.trace:${key}`;

/** Lo que se recuerda de quien se va, cifrado y con fecha de caducidad (CIT-24). */
export class TraceService {
  constructor(private readonly ctx: CitasContext) {}

  async leaveProfile(tx: CitasDb, accountId: string, former: Former): Promise<void> {
    await this.store(tx, accountId, former, FIXED_MS);
  }

  /** La edad y el género del perfil que borró hace poco. */
  async former(accountId: string, db: CitasDb = this.ctx.db): Promise<Former | null> {
    const [found] = await this.find<Former>(db, [accountId]);
    return found ?? null;
  }

  async leaveAccount(contacts: string[], departed: Departed): Promise<void> {
    if (!departed.removed && !departed.separated.length) return;
    for (const contact of contacts) await this.store(this.ctx.db, contact, departed, DEPARTED_MS);
  }

  /** Lo que dejó una cuenta borrada que tenía alguno de estos contactos. */
  departed(tx: CitasDb, contacts: string[]): Promise<Departed[]> {
    return this.find<Departed>(tx, contacts);
  }

  async forget(keys: string[], db: CitasDb = this.ctx.db): Promise<void> {
    if (keys.length) await db.delete(traces).where(inArray(traces.key, keys));
  }

  async purgeExpired(): Promise<void> {
    await this.ctx.db.delete(traces).where(lt(traces.until, this.ctx.clock.now()));
  }

  private async store(db: CitasDb, key: string, value: Former | Departed, ms: number) {
    const sealed = sealJson(this.ctx.keys.field, purpose(key), value);
    const until = new Date(this.ctx.clock.now().getTime() + ms);
    await db
      .insert(traces)
      .values({ key, sealed, until })
      .onConflictDoUpdate({ target: traces.key, set: { sealed, until } });
  }

  private async find<T>(db: CitasDb, keys: string[]): Promise<T[]> {
    if (!keys.length) return [];
    const rows = await db
      .select()
      .from(traces)
      .where(and(inArray(traces.key, keys), gt(traces.until, this.ctx.clock.now())));
    return rows.map(({ key, sealed }) => unsealJson<T>(this.ctx.keys.field, purpose(key), sealed));
  }
}
