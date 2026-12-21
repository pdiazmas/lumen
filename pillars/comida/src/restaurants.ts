import {
  LumenError,
  type Dish,
  type Restaurant,
  type RestaurantCard,
  type RestaurantQuery,
} from '@lumen/contracts';
import { and, arrayContains, asc, eq, exists, ilike, inArray, or } from 'drizzle-orm';
import type { ComidaContext } from './context';
import { dishes, restaurants } from './schema';

export type RestaurantRow = typeof restaurants.$inferSelect;
export type DishRow = typeof dishes.$inferSelect;

/** Todos los restaurantes de prueba están en la misma zona horaria. */
const TIME_ZONE = 'Europe/Madrid';
const DAY_MINUTES = 24 * 60;
const two = (n: number) => String(n).padStart(2, '0');
const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Minutos desde medianoche en la hora local de los restaurantes. */
function localMinutes(now: Date): number {
  const parts = clock.formatToParts(now);
  const value = (type: string) => Number(parts.find((part) => part.type === type)!.value);
  return value('hour') * 60 + value('minute');
}

/** `true` si está dentro del horario; abrir y cerrar a la misma hora es no cerrar nunca. */
export function isOpen(row: Pick<RestaurantRow, 'opensAt' | 'closesAt'>, now: Date): boolean {
  if (row.opensAt === row.closesAt) return true;
  const minutes = localMinutes(now);
  return row.opensAt < row.closesAt
    ? minutes >= row.opensAt && minutes < row.closesAt
    : minutes >= row.opensAt || minutes < row.closesAt;
}

const escapeLike = (text: string) => text.replace(/[\\%_]/g, (char) => `\\${char}`);

const dishView = (row: DishRow): Dish => ({
  id: row.id,
  name: row.name,
  description: row.description,
  priceCents: row.priceCents,
  allergens: row.allergens,
  traces: row.traces,
  diets: row.diets,
});

/** Restaurantes y su carta (COM-02, COM-04, COM-23). */
export class RestaurantService {
  constructor(private readonly ctx: ComidaContext) {}

  private card(row: RestaurantRow): RestaurantCard {
    const closes = row.closesAt % DAY_MINUTES;
    return {
      id: row.id,
      name: row.name,
      cuisine: row.cuisine,
      priceLevel: row.priceLevel,
      prepMinutes: row.prepMinutes,
      deliveryFeeCents: row.deliveryFeeCents,
      delivery: row.delivery,
      pickup: row.pickup,
      open: isOpen(row, this.ctx.clock.now()),
      closesAt: `${two(Math.floor(closes / 60))}:${two(closes % 60)}`,
    };
  }

  /** Los abiertos primero. La búsqueda mira el restaurante y sus platos: «pizza» encuentra la sección Pizzas. */
  async list(query: RestaurantQuery): Promise<RestaurantCard[]> {
    const dishOf = (condition: ReturnType<typeof eq>) =>
      exists(
        this.ctx.db
          .select({ id: dishes.id })
          .from(dishes)
          .where(and(eq(dishes.restaurantId, restaurants.id), dishes.available, condition)),
      );
    const pattern = query.q ? `%${escapeLike(query.q)}%` : null;
    const rows = await this.ctx.db
      .select()
      .from(restaurants)
      .where(
        and(
          restaurants.active,
          query.cuisine ? eq(restaurants.cuisine, query.cuisine) : undefined,
          query.mode === 'domicilio' ? restaurants.delivery : undefined,
          query.mode === 'recoger' ? restaurants.pickup : undefined,
          query.diet ? dishOf(arrayContains(dishes.diets, [query.diet])) : undefined,
          pattern
            ? or(
                ilike(restaurants.name, pattern),
                ilike(restaurants.description, pattern),
                dishOf(or(ilike(dishes.name, pattern), ilike(dishes.section, pattern))!),
              )
            : undefined,
        ),
      )
      .orderBy(asc(restaurants.position));
    const cards = rows.map((row) => this.card(row));
    return [...cards.filter((c) => c.open), ...cards.filter((c) => !c.open)];
  }

  async row(id: string): Promise<RestaurantRow> {
    const [row] = await this.ctx.db
      .select()
      .from(restaurants)
      .where(and(eq(restaurants.id, id), restaurants.active));
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  /** Platos disponibles de un restaurante, por su identificador. */
  async dishRows(restaurantId: string, ids: string[]): Promise<DishRow[]> {
    return this.ctx.db
      .select()
      .from(dishes)
      .where(and(eq(dishes.restaurantId, restaurantId), dishes.available, inArray(dishes.id, ids)));
  }

  /** Ficha con la carta agrupada por secciones, en el orden que puso el restaurante. */
  async get(id: string): Promise<Restaurant> {
    const row = await this.row(id);
    const menu = await this.ctx.db
      .select()
      .from(dishes)
      .where(and(eq(dishes.restaurantId, id), dishes.available))
      .orderBy(asc(dishes.position));
    const sections = new Map<string, Dish[]>();
    for (const dish of menu) {
      sections.set(dish.section, [...(sections.get(dish.section) ?? []), dishView(dish)]);
    }
    return {
      ...this.card(row),
      description: row.description,
      address: row.address,
      sections: [...sections].map(([name, list]) => ({ name, dishes: list })),
    };
  }
}
