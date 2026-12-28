import {
  DATING_AGE_MAX,
  DATING_AGE_MIN,
  GenderSchema,
  datingAgeRange,
  type DatingPreferences,
} from '@lumen/contracts';
import { eq, inArray } from 'drizzle-orm';
import type { CitasContext, CitasDb } from './context';
import { preferences, type SensitivePreferences } from './schema';
import { sealJson, unsealJson } from './sealing';

/** Por defecto: todos los géneros, 50 km y unos años arriba y abajo de la propia edad. */
export const defaultPreferences = (age: number | null): DatingPreferences => ({
  interestedIn: [...GenderSchema.options],
  ...(age === null ? { ageMin: DATING_AGE_MIN, ageMax: DATING_AGE_MAX } : datingAgeRange(age)),
  maxDistanceKm: 50,
  expandRange: true,
  intentions: [],
});

const purpose = (accountId: string) => `citas.preferences:${accountId}`;

/** A quién quiere ver cada persona (CIT-34), con lo sensible cifrado (SEC-15). */
export class PreferencesService {
  constructor(private readonly ctx: CitasContext) {}

  private open({
    accountId,
    sensitive,
    ageMin,
    ageMax,
    maxDistanceKm,
    expandRange,
  }: typeof preferences.$inferSelect): DatingPreferences {
    const { interestedIn, intentions } = unsealJson<SensitivePreferences>(
      this.ctx.keys.field,
      purpose(accountId),
      sensitive,
    );
    return { interestedIn, ageMin, ageMax, maxDistanceKm, expandRange, intentions };
  }

  async get(accountId: string, age: number | null): Promise<DatingPreferences> {
    return (await this.stored(accountId)) ?? defaultPreferences(age);
  }

  /** Solo las que ha guardado la persona, sin las de por defecto. */
  async stored(accountId: string): Promise<DatingPreferences | null> {
    const [row] = await this.ctx.db
      .select()
      .from(preferences)
      .where(eq(preferences.accountId, accountId));
    return row ? this.legible(row) : null;
  }

  /** Unas dañadas son como si no estuvieran: al guardarlas otra vez quedan bien. */
  private legible(row: typeof preferences.$inferSelect): DatingPreferences | null {
    try {
      return this.open(row);
    } catch {
      this.ctx.warn?.('Citas: hay unas preferencias que no se pueden descifrar');
      return null;
    }
  }

  /**
   * Preferencias de varias personas a la vez, por id, con las de por defecto según su edad. Falta quien
   * las tenga dañadas: con las de por defecto se la enseñaría a quien excluyó.
   */
  async many(ages: Map<string, number | null>): Promise<Map<string, DatingPreferences>> {
    const ids = [...ages.keys()];
    const rows = ids.length
      ? await this.ctx.db.select().from(preferences).where(inArray(preferences.accountId, ids))
      : [];
    const found = new Map([...ages].map(([id, age]) => [id, defaultPreferences(age)]));
    for (const row of rows) {
      const wanted = this.legible(row);
      if (wanted) found.set(row.accountId, wanted);
      else found.delete(row.accountId);
    }
    return found;
  }

  async set(
    accountId: string,
    change: DatingPreferences,
    db: CitasDb = this.ctx.db,
  ): Promise<DatingPreferences> {
    const { interestedIn, intentions, ageMin, ageMax, maxDistanceKm, expandRange } = change;
    const sensitive: SensitivePreferences = { interestedIn, intentions };
    const values = {
      sensitive: sealJson(this.ctx.keys.field, purpose(accountId), sensitive),
      ageMin,
      ageMax,
      maxDistanceKm,
      expandRange,
      updatedAt: this.ctx.clock.now(),
    };
    await db
      .insert(preferences)
      .values({ accountId, ...values })
      .onConflictDoUpdate({ target: preferences.accountId, set: values });
    return change;
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(preferences).where(eq(preferences.accountId, accountId));
  }
}
