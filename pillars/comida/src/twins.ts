import { LumenError } from '@lumen/contracts';
import { plain } from '@lumen/search';
import { and, sql, type SQLWrapper } from 'drizzle-orm';
import type { ComidaContext, ComidaDb, ComidaTx } from './context';
import { LISTED, restaurants } from './schema';

export interface VenueSign {
  /** Quien lo lleva: los suyos no cuentan. */
  ownerId: string | null;
  name: string;
  address: string;
}

/**
 * El texto sin tildes, mayúsculas ni signos: «C/ Major, 5» y «c major 5» son la misma dirección, y
 * «Major 1, 2» y «Major 12» no. Si solo tiene signos (un emoji), cuenta tal cual.
 */
const bare = (text: SQLWrapper | string) =>
  sql`coalesce(nullif(trim(regexp_replace(${plain(text)}, '[^[:alnum:]]+', ' ', 'g')), ''), ${text})`;

/**
 * Si otra persona tiene abierto un local con ese nombre y esa dirección. Uno retirado, o de una
 * cuenta que ya no puede entrar, no ocupa el sitio: puede ser de quien suplantaba.
 */
export async function hasTwin(
  ctx: ComidaContext,
  db: ComidaDb | ComidaTx,
  { ownerId, name, address }: VenueSign,
): Promise<boolean> {
  const same = await db
    .select({ ownerId: restaurants.ownerId })
    .from(restaurants)
    .where(
      and(
        LISTED,
        sql`${restaurants.ownerId} is distinct from ${ownerId}`,
        sql`${bare(restaurants.name)} = ${bare(name)}`,
        sql`${bare(restaurants.address)} = ${bare(address)}`,
      ),
    );
  const attended = await ctx.activeAmong(same.flatMap((row) => row.ownerId ?? []));
  return same.some((row) => !row.ownerId || attended.has(row.ownerId));
}

/**
 * Nadie abre un restaurante con el nombre y la dirección de otro abierto, ni vuelve uno retirado
 * mientras otro los usa: quien pide no los distinguiría y podría pagar al que no es. Los que lo
 * intentan a la vez esperan uno al otro.
 */
export async function assertUnique(
  ctx: ComidaContext,
  tx: ComidaTx,
  venue: VenueSign,
): Promise<void> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended('local:' || ${bare(venue.name)}, 0))`,
  );
  if (await hasTwin(ctx, tx, venue)) throw new LumenError('VENUE_EXISTS');
}
