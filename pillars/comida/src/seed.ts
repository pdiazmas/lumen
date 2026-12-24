import type { Allergen, Cuisine, Diet, PriceLevel } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, eq, isNull } from 'drizzle-orm';
import type { ComidaContext } from './context';
import { dishes, restaurants } from './schema';

interface SeedDish {
  name: string;
  description: string;
  priceCents: number;
  allergens?: Allergen[];
  traces?: Allergen[];
  diets?: Diet[];
}

interface SeedRestaurant {
  name: string;
  cuisine: Cuisine;
  priceLevel: PriceLevel;
  description: string;
  address: string;
  prepMinutes: number;
  deliveryFeeCents: number;
  /** Horario `[abre, cierra]` en horas; `[0, 0]` no cierra. */
  hours: [number, number];
  pickup?: boolean;
  delivery?: boolean;
  /** Plazas que se reservan a la vez; 0 si no admite reservas. */
  seats?: number;
  /** Descuento en la carta por reservar, en tanto por ciento. */
  bookingDiscount?: number;
  menu: Record<string, SeedDish[]>;
}

/**
 * Restaurantes inventados para desarrollo y pruebas (datos sintéticos, AGENTS.md). Los de verdad
 * entrarán por el panel de restaurante (COM-28).
 */
const DEMO: SeedRestaurant[] = [
  {
    name: 'Can Segre',
    cuisine: 'catalana',
    priceLevel: 2,
    description: 'Cocina catalana de mercado, arroces y brasa.',
    address: 'Carrer Major 20, Lleida',
    prepMinutes: 20,
    deliveryFeeCents: 190,
    hours: [12, 23.5],
    bookingDiscount: 15,
    menu: {
      Arroces: [
        {
          name: 'Arroz de montaña',
          description: 'Setas, butifarra y alcachofa. Para una persona.',
          priceCents: 1450,
          allergens: ['sulfitos', 'apio'],
          traces: ['gluten'],
        },
        {
          name: 'Arroz negro',
          description: 'Con sepia y alioli suave.',
          priceCents: 1500,
          allergens: ['moluscos', 'huevos', 'pescado'],
        },
      ],
      'Para compartir': [
        {
          name: 'Coca de recapte',
          description: 'Escalivada y anchoas sobre masa fina.',
          priceCents: 750,
          allergens: ['gluten', 'pescado'],
        },
        {
          name: 'Escalivada',
          description: 'Pimiento, berenjena y cebolla a la brasa.',
          priceCents: 690,
          diets: ['vegano', 'vegetariano', 'sin-gluten'],
        },
      ],
      Postres: [
        {
          name: 'Crema catalana',
          description: 'Quemada al momento.',
          priceCents: 520,
          allergens: ['lacteos', 'huevos'],
          diets: ['vegetariano', 'sin-gluten'],
        },
      ],
    },
  },
  {
    name: 'Nori Sushi',
    cuisine: 'japonesa',
    priceLevel: 2,
    description: 'Sushi hecho al momento y platos calientes japoneses.',
    address: 'Avinguda Prat de la Riba 41, Lleida',
    prepMinutes: 25,
    deliveryFeeCents: 250,
    hours: [13, 23],
    menu: {
      Menús: [
        {
          name: 'Menú para dos',
          description: '24 piezas variadas, edamame y sopa de miso.',
          priceCents: 2490,
          allergens: ['pescado', 'soja', 'sesamo', 'crustaceos', 'gluten'],
        },
      ],
      Sushi: [
        {
          name: 'Uramaki de salmón',
          description: 'Ocho piezas con aguacate y sésamo.',
          priceCents: 890,
          allergens: ['pescado', 'sesamo', 'soja'],
        },
        {
          name: 'Maki de pepino',
          description: 'Seis piezas.',
          priceCents: 450,
          allergens: ['soja'],
          diets: ['vegano', 'vegetariano'],
        },
      ],
      Calientes: [
        {
          name: 'Gyozas de verduras',
          description: 'Seis unidades a la plancha.',
          priceCents: 620,
          allergens: ['gluten', 'soja', 'sesamo'],
          diets: ['vegano', 'vegetariano'],
        },
      ],
    },
  },
  {
    name: 'Brasa 25',
    cuisine: 'brasa',
    priceLevel: 2,
    description: 'Carnes y verduras a la brasa de encina.',
    address: 'Rambla Ferran 25, Lleida',
    prepMinutes: 30,
    deliveryFeeCents: 290,
    hours: [13, 0.5],
    menu: {
      Brasa: [
        {
          name: 'Pollo a la brasa',
          description: 'Medio pollo con patatas.',
          priceCents: 1190,
          diets: ['sin-gluten'],
        },
        {
          name: 'Butifarra con judías',
          description: 'Butifarra de payés y judías del ganxet.',
          priceCents: 1090,
          allergens: ['sulfitos'],
          diets: ['sin-gluten'],
        },
        {
          name: 'Parrillada de verduras',
          description: 'Con romesco aparte.',
          priceCents: 980,
          allergens: ['frutos-secos'],
          diets: ['vegano', 'vegetariano', 'sin-gluten'],
        },
      ],
    },
  },
  {
    name: 'Verd Viu',
    cuisine: 'vegana',
    priceLevel: 1,
    description: 'Cocina vegetal, boles y hamburguesas sin nada animal.',
    address: 'Carrer Cavallers 12, Lleida',
    prepMinutes: 15,
    deliveryFeeCents: 190,
    hours: [0, 0],
    menu: {
      Boles: [
        {
          name: 'Bol de quinoa',
          description: 'Quinoa, garbanzos asados, aguacate y tahini.',
          priceCents: 950,
          allergens: ['sesamo'],
          diets: ['vegano', 'vegetariano', 'sin-gluten'],
        },
        {
          name: 'Bol de tofu teriyaki',
          description: 'Arroz, tofu, brócoli y zanahoria.',
          priceCents: 990,
          allergens: ['soja', 'gluten', 'sesamo'],
          diets: ['vegano', 'vegetariano'],
        },
      ],
      Hamburguesas: [
        {
          name: 'Hamburguesa de lentejas',
          description: 'Con cebolla caramelizada y patatas.',
          priceCents: 1090,
          allergens: ['gluten', 'mostaza'],
          traces: ['frutos-secos'],
          diets: ['vegano', 'vegetariano'],
        },
      ],
    },
  },
  {
    name: 'Forno Ponent',
    cuisine: 'italiana',
    priceLevel: 1,
    description: 'Pizzas de masa madre en horno de leña.',
    address: 'Carrer Bisbe Ruano 8, Lleida',
    prepMinutes: 20,
    deliveryFeeCents: 0,
    hours: [0, 0],
    menu: {
      Pizzas: [
        {
          name: 'Margarita',
          description: 'Tomate, mozzarella y albahaca.',
          priceCents: 890,
          allergens: ['gluten', 'lacteos'],
          diets: ['vegetariano'],
        },
        {
          name: 'Diavola',
          description: 'Salami picante y mozzarella.',
          priceCents: 1090,
          allergens: ['gluten', 'lacteos', 'sulfitos'],
        },
        {
          name: 'Hortelana',
          description: 'Verduras asadas, sin queso.',
          priceCents: 990,
          allergens: ['gluten'],
          diets: ['vegano', 'vegetariano'],
        },
      ],
      Postres: [
        {
          name: 'Tiramisú',
          description: 'Casero.',
          priceCents: 490,
          allergens: ['gluten', 'lacteos', 'huevos'],
          diets: ['vegetariano'],
        },
      ],
    },
  },
  {
    name: 'La Huerta de Lleida',
    cuisine: 'mediterranea',
    priceLevel: 3,
    description: 'Producto de la huerta y pescado del día. Solo para recoger.',
    address: 'Passeig de Ronda 60, Lleida',
    prepMinutes: 35,
    deliveryFeeCents: 0,
    hours: [13, 23],
    delivery: false,
    menu: {
      Principales: [
        {
          name: 'Lubina a la sal',
          description: 'Con verduras de temporada.',
          priceCents: 2250,
          allergens: ['pescado'],
          diets: ['sin-gluten'],
        },
        {
          name: 'Ensalada de tomate y ventresca',
          description: 'Tomate de Montserrat y cebolla dulce.',
          priceCents: 1350,
          allergens: ['pescado'],
          diets: ['sin-gluten'],
        },
      ],
    },
  },
];

const HOUR_MINUTES = 60;
const DEMO_SEATS = 24;

/** Llena la base vacía con los restaurantes de prueba. Con datos ya dentro no hace nada. */
export async function seedDemo(ctx: ComidaContext): Promise<void> {
  const [existing] = await ctx.db.select({ id: restaurants.id }).from(restaurants).limit(1);
  if (existing) {
    // Bases sembradas antes de que hubiera reservas: se les pone el aforo de prueba.
    for (const { name, seats = DEMO_SEATS } of DEMO) {
      await ctx.db
        .update(restaurants)
        .set({ seats })
        .where(and(eq(restaurants.name, name), eq(restaurants.seats, 0)));
    }
    return;
  }
  await ctx.db.transaction(async (tx) => {
    for (const [position, { menu, hours, ...restaurant }] of DEMO.entries()) {
      const id = uuidv7();
      await tx.insert(restaurants).values({
        delivery: true,
        pickup: true,
        seats: DEMO_SEATS,
        ...restaurant,
        id,
        opensAt: hours[0] * HOUR_MINUTES,
        closesAt: hours[1] * HOUR_MINUTES,
        position,
      });
      const menuDishes = Object.entries(menu).flatMap(([section, list]) =>
        list.map((dish) => ({ section, ...dish })),
      );
      await tx.insert(dishes).values(
        menuDishes.map((dish, dishPosition) => ({
          allergens: [],
          traces: [],
          diets: [],
          ...dish,
          id: uuidv7(),
          restaurantId: id,
          position: dishPosition,
        })),
      );
    }
  });
}

/** Un restaurante de prueba por su nombre, para enlazarlo con su empresa de Trabajo (TRA-29). */
export async function demoVenueId(ctx: ComidaContext, name: string): Promise<string | null> {
  const [row] = await ctx.db
    .select({ id: restaurants.id })
    .from(restaurants)
    .where(and(eq(restaurants.name, name), isNull(restaurants.ownerId)))
    .limit(1);
  return row?.id ?? null;
}
