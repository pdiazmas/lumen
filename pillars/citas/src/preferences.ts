import {
  DATING_AGE_MAX,
  DATING_AGE_MIN,
  GenderSchema,
  type DatingPreferences,
} from '@lumen/contracts';
import { eq, inArray } from 'drizzle-orm';
import type { CitasContext } from './context';
import { preferences } from './schema';

const clampAge = (age: number) => Math.min(DATING_AGE_MAX, Math.max(DATING_AGE_MIN, age));

/** Por defecto: todos los géneros, 30 km y unos años arriba y abajo de la propia edad. */
export const defaultPreferences = (age: number | null): DatingPreferences => ({
  interestedIn: [...GenderSchema.options],
  ageMin: age === null ? DATING_AGE_MIN : clampAge(age - 5),
  ageMax: age === null ? DATING_AGE_MAX : clampAge(age + 8),
  maxDistanceKm: 30,
  expandRange: true,
  intentions: [],
});

const toPreferences = ({
  interestedIn,
  ageMin,
  ageMax,
  maxDistanceKm,
  expandRange,
  intentions,
}: typeof preferences.$inferSelect): DatingPreferences => ({
  interestedIn,
  ageMin,
  ageMax,
  maxDistanceKm,
  expandRange,
  intentions,
});

/** A quién quiere ver cada persona (CIT-34). */
export class PreferencesService {
  constructor(private readonly ctx: CitasContext) {}

  async get(accountId: string, age: number | null): Promise<DatingPreferences> {
    const found = await this.many(new Map([[accountId, age]]));
    return found.get(accountId)!;
  }

  /** Preferencias de varias personas a la vez, por id, con las de por defecto según su edad. */
  async many(ages: Map<string, number | null>): Promise<Map<string, DatingPreferences>> {
    const ids = [...ages.keys()];
    const rows = ids.length
      ? await this.ctx.db.select().from(preferences).where(inArray(preferences.accountId, ids))
      : [];
    const stored = new Map(rows.map((r) => [r.accountId, toPreferences(r)]));
    return new Map(
      ids.map((id) => [id, stored.get(id) ?? defaultPreferences(ages.get(id) ?? null)]),
    );
  }

  async set(accountId: string, change: DatingPreferences): Promise<DatingPreferences> {
    const values = { ...change, updatedAt: this.ctx.clock.now() };
    await this.ctx.db
      .insert(preferences)
      .values({ accountId, ...values })
      .onConflictDoUpdate({ target: preferences.accountId, set: values });
    return change;
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(preferences).where(eq(preferences.accountId, accountId));
  }
}
