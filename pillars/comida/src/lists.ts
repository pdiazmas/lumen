import {
  FOOD_LIST_ITEMS_MAX,
  FOOD_LISTS_MAX,
  LumenError,
  type FoodList,
  type FoodListDetail,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { lockAccount, type ComidaContext } from './context';
import type { RestaurantService } from './restaurants';
import { LISTED, foodListItems, foodLists, restaurants } from './schema';

type ListRow = typeof foodLists.$inferSelect;

/**
 * Listas propias de restaurantes (COM-07). Una lista compartida se abre con su enlace, que lleva un
 * identificador imposible de adivinar, y no dice de quién es.
 */
export class FoodListService {
  constructor(
    private readonly ctx: ComidaContext,
    private readonly restaurantService: RestaurantService,
  ) {}

  private async owned(ownerId: string, id: string): Promise<ListRow> {
    const [row] = await this.ctx.db
      .select()
      .from(foodLists)
      .where(and(eq(foodLists.id, id), eq(foodLists.ownerId, ownerId)));
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  async list(ownerId: string): Promise<FoodList[]> {
    const rows = await this.ctx.db
      .select()
      .from(foodLists)
      .where(eq(foodLists.ownerId, ownerId))
      .orderBy(asc(foodLists.id));
    const items = rows.length
      ? await this.ctx.db
          .select()
          .from(foodListItems)
          .where(
            inArray(
              foodListItems.listId,
              rows.map((row) => row.id),
            ),
          )
      : [];
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      shared: row.shared,
      restaurantIds: items.filter((item) => item.listId === row.id).map((i) => i.restaurantId),
    }));
  }

  async create(ownerId: string, name: string): Promise<FoodList[]> {
    const createdAt = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      await lockAccount(tx, ownerId);
      const mine = eq(foodLists.ownerId, ownerId);
      // Con el mismo nombre es la misma lista: un reintento no la repite.
      if (await tx.$count(foodLists, and(mine, eq(foodLists.name, name)))) return;
      if ((await tx.$count(foodLists, mine)) >= FOOD_LISTS_MAX) throw new LumenError('CONFLICT');
      await tx
        .insert(foodLists)
        .values({ id: uuidv7(createdAt.getTime()), ownerId, name, shared: false, createdAt });
    });
    return this.list(ownerId);
  }

  async remove(ownerId: string, id: string): Promise<void> {
    await this.owned(ownerId, id);
    await this.ctx.db.delete(foodLists).where(eq(foodLists.id, id));
  }

  async setShared(ownerId: string, id: string, shared: boolean): Promise<void> {
    const list = await this.owned(ownerId, id);
    // Moderación la retiró: se queda para quien la hizo.
    if (shared && list.removedAt) throw new LumenError('FORBIDDEN');
    await this.ctx.db.update(foodLists).set({ shared }).where(eq(foodLists.id, id));
  }

  /** Mete o saca un restaurante de una lista propia. */
  async setItem(ownerId: string, id: string, restaurantId: string, on: boolean): Promise<void> {
    await this.owned(ownerId, id);
    const item = and(eq(foodListItems.listId, id), eq(foodListItems.restaurantId, restaurantId));
    if (!on) {
      await this.ctx.db.delete(foodListItems).where(item);
      return;
    }
    await this.restaurantService.venue(restaurantId, ownerId);
    await this.ctx.db.transaction(async (tx) => {
      // Bloqueada: si se borra a la vez, lo dice; y el tope vale aunque se añadan varios juntos.
      const [list] = await tx
        .select({ id: foodLists.id })
        .from(foodLists)
        .where(eq(foodLists.id, id))
        .for('update');
      if (!list) throw new LumenError('NOT_FOUND');
      const count = await tx.$count(foodListItems, eq(foodListItems.listId, id));
      if (count >= FOOD_LIST_ITEMS_MAX) throw new LumenError('CONFLICT');
      await tx
        .insert(foodListItems)
        .values({ listId: id, restaurantId, createdAt: this.ctx.clock.now() })
        .onConflictDoNothing();
    });
  }

  /** La lista con sus locales: para quien la creó o, si está compartida, para quien tenga el enlace. */
  async get(viewerId: string, id: string): Promise<FoodListDetail> {
    const [row] = await this.ctx.db.select().from(foodLists).where(eq(foodLists.id, id));
    const mine = row?.ownerId === viewerId;
    if (!row || !(mine || (row.shared && !row.removedAt))) throw new LumenError('NOT_FOUND');
    // Lo de una cuenta con una medida no lo ve nadie más (D-188).
    if (!mine && !(await this.ctx.activeAmong([row.ownerId])).has(row.ownerId))
      throw new LumenError('NOT_FOUND');
    const rows = await this.ctx.db
      .select({ restaurant: restaurants })
      .from(foodListItems)
      .innerJoin(restaurants, eq(restaurants.id, foodListItems.restaurantId))
      .where(and(eq(foodListItems.listId, id), LISTED))
      .orderBy(desc(foodListItems.createdAt));
    return {
      id: row.id,
      name: row.name,
      shared: row.shared,
      mine,
      restaurants: await this.restaurantService.cards(
        rows.map((r) => r.restaurant),
        viewerId,
      ),
    };
  }

  /** Baja de la cuenta: fuera sus listas (y, en cascada, lo que tenían dentro). */
  async purge(ownerId: string): Promise<void> {
    await this.ctx.db.delete(foodLists).where(eq(foodLists.ownerId, ownerId));
  }
}
