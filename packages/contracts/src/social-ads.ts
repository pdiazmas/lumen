import { z } from 'zod';
import { IdSchema } from './common';
import { PostSchema } from './social-posts';

/**
 * Anuncios en Reels (EMP-06): un negocio promociona un reel suyo con un producto que se compra sin
 * salir del vídeo. Van intercalados entre los reels, marcados siempre como publicidad.
 */

/** Reels normales entre un anuncio y el siguiente, para no cansar. */
export const REELS_PER_AD = 8;
/** Anuncios que se mandan de una vez. */
export const REEL_ADS_MAX = 10;
/** Anuncios que puede tener una cuenta por restaurante. */
export const VENUE_ADS_MAX = 20;

/** Qué se vende: un plato de Comida o un producto de la Tienda. La app elige con él su ficha. */
export const AD_PRODUCT_KINDS = ['plato', 'producto'] as const;

/** Lo que se vende en el anuncio. Nombre y precio los pone el servidor con la carta de ahora. */
export const AdProductSchema = z
  .object({
    kind: z.enum(AD_PRODUCT_KINDS),
    id: IdSchema,
    name: z.string(),
    priceCents: z.number().int(),
    venueId: IdSchema,
    venueName: z.string(),
    /** Solo de la Tienda: su foto y lo que cuesta enviarlo. */
    photoId: IdSchema.optional(),
    shippingCents: z.number().int().optional(),
  })
  .strict();
export type AdProduct = z.infer<typeof AdProductSchema>;

export const ReelAdSchema = z
  .object({
    id: IdSchema,
    post: PostSchema,
    product: AdProductSchema,
    /** Elegido por los gustos de quien mira (solo con su permiso, NUC-24) o igual para todos. */
    personalized: z.boolean(),
    /** Quien mira acepta la publicidad personalizada, aunque este no se eligiera por sus gustos. */
    consented: z.boolean().default(false),
  })
  .strict();
export type ReelAd = z.infer<typeof ReelAdSchema>;

export const ReelAdsSchema = z
  .object({
    ads: z.array(ReelAdSchema),
    /** Cada cuántos reels va un anuncio: lo decide el servidor para cambiarlo sin tocar la app. */
    every: z.number().int().min(1),
  })
  .strict();
export type ReelAds = z.infer<typeof ReelAdsSchema>;

/** Lo que se hace con un anuncio: verlo, abrir el producto o pedir no verlo más. */
export const AdEventSchema = z.object({ event: z.enum(['visto', 'abierto', 'oculto']) }).strict();
export type AdEvent = z.infer<typeof AdEventSchema>;

export const AdCreateSchema = z.object({ postId: IdSchema, productId: IdSchema }).strict();
export type AdCreate = z.infer<typeof AdCreateSchema>;

export const AdUpdateSchema = z.object({ active: z.boolean() }).strict();
export type AdUpdate = z.infer<typeof AdUpdateSchema>;

/** Días desde que alguien abre el producto de un anuncio en los que comprarlo cuenta como venta suya. */
export const AD_ATTRIBUTION_DAYS = 7;

/** Por qué no se puede comprar un producto: lo apagó o se retiró, no quedan o la tienda descansa. */
export const OFF_SALE_REASONS = ['sin-producto', 'agotado', 'vacaciones'] as const;
/** Un producto que se anuncia y ahora no se vende. */
export interface OffSale {
  product: AdProduct;
  why: (typeof OFF_SALE_REASONS)[number];
}

/** Si sale o por qué no: en pausa, sin nada que comprar o con el reel archivado o retirado. */
export const VENUE_AD_STATES = ['activo', 'pausado', 'sin-reel', ...OFF_SALE_REASONS] as const;
export const VenueAdStateSchema = z.enum(VENUE_AD_STATES);
export type VenueAdState = z.infer<typeof VenueAdStateSchema>;

/** Un anuncio visto por el negocio: solo recuentos, nunca quién lo ha visto. */
export const VenueAdSchema = z
  .object({
    id: IdSchema,
    post: PostSchema,
    /** Lo que se anuncia, aunque ahora no se venda; nulo si ya no se sabe qué era. */
    product: AdProductSchema.nullable(),
    active: z.boolean(),
    state: VenueAdStateSchema.default('activo'),
    views: z.number().int(),
    opens: z.number().int(),
    /** Unidades vendidas por el anuncio, lo cobrado por ellas y lo que se queda LUMEN; solo Tienda. */
    sales: z.number().int().default(0),
    salesCents: z.number().int().default(0),
    commissionCents: z.number().int().default(0),
  })
  .strict();
export type VenueAd = z.infer<typeof VenueAdSchema>;

/** Un anuncio que ya no sale, porque se quitó o se borró su reel, y lo que aún vende. */
export const StoppedAdSchema = VenueAdSchema.omit({ post: true, active: true, state: true });
export type StoppedAd = z.infer<typeof StoppedAdSchema>;

/** Pantalla «Anuncios en reels» de un restaurante: los suyos y con qué puede hacer otro. */
export const VenueAdsSchema = z
  .object({
    ads: z.array(VenueAdSchema),
    /** Los que se quitaron hace poco: quien los abrió aún puede comprar y cuenta como venta suya. */
    stopped: z.array(StoppedAdSchema).default([]),
    /** Reels propios que etiquetan el restaurante. */
    reels: z.array(PostSchema),
    products: z.array(AdProductSchema),
    /** Con la cuenta privada, los anuncios solo los ven sus seguidores. */
    privateAccount: z.boolean(),
  })
  .strict();
export type VenueAds = z.infer<typeof VenueAdsSchema>;
