import { uuidv7 } from '@lumen/crypto';
import { ProductQuerySchema } from '@lumen/contracts';
import { ANA, BLAI, CARLA, DANI, DAY, setupTienda, type TiendaEnv } from './harness';

let env: TiendaEnv;
beforeEach(async () => {
  env = await setupTienda();
});
afterEach(() => env.close());

const list = async (query: Record<string, string> = {}, viewer = CARLA) =>
  env.tienda.catalog.list(viewer, ProductQuerySchema.parse(query));
const names = async (query?: Record<string, string>) =>
  (await list(query)).products.map((product) => product.name);

describe('Catálogo de la Tienda', () => {
  test('se busca por texto, categoría y tienda, y se ordena por precio', async () => {
    const shop = await env.openShop(ANA, 'Barro y Sal');
    await env.openShop(BLAI, 'Moda Nord');
    await env.sell(ANA, { name: 'Taza', priceCents: 1_500 });
    await env.sell(ANA, { name: 'Plato 100%', priceCents: 900 });
    await env.sell(BLAI, { name: 'Camiseta', category: 'moda', priceCents: 2_500 });
    expect(await names({ sort: 'barato' })).toEqual(['Plato 100%', 'Taza', 'Camiseta']);
    expect(await names({ sort: 'caro' })).toEqual(['Camiseta', 'Taza', 'Plato 100%']);
    expect(await names({ category: 'moda' })).toEqual(['Camiseta']);
    expect(await names({ shopId: shop.id, sort: 'nuevo' })).toEqual(['Plato 100%', 'Taza']);
    expect(await names({ q: 'nord' })).toEqual(['Camiseta']);
    expect(await names({ q: 'camiseta nord' })).toEqual(['Camiseta']);
    // El comodín de SQL se busca como texto.
    expect(await names({ q: '%' })).toEqual(['Plato 100%']);
  });

  test('las páginas no repiten ni se dejan nada', async () => {
    await env.openShop(ANA, 'Barro y Sal');
    const photoIds = [await env.photo(ANA)];
    for (let n = 0; n < 21; n += 1) await env.sell(ANA, { name: `Pieza ${n}`, photoIds });
    const first = await list();
    const second = await list({ page: String(first.nextPage) });
    expect(first.products).toHaveLength(20);
    expect(second.nextPage).toBeNull();
    expect(new Set([...first.products, ...second.products].map((p) => p.id)).size).toBe(21);
  });

  test('lo guardado sube su categoría en lo recomendado', async () => {
    await env.openShop(ANA, 'Barro y Sal');
    const toy = await env.sell(ANA, { name: 'Peluche', category: 'infantil' });
    await env.sell(ANA, { name: 'Taza' });
    expect(await names()).toEqual(['Taza', 'Peluche']);
    await env.tienda.catalog.setSaved(CARLA, toy.id, true);
    expect(await names()).toEqual(['Peluche', 'Taza']);
    expect((await list({ saved: '1' })).products).toMatchObject([{ id: toy.id, saved: true }]);
    await env.tienda.catalog.setSaved(CARLA, toy.id, false);
    expect((await list({ saved: '1' })).products).toEqual([]);
  });

  test('lo pausado y lo retirado por moderación no se ve ni se compra', async () => {
    await env.openShop(ANA, 'Barro y Sal');
    const { id, variants } = await env.sell(ANA);
    const hidden = async () => {
      expect(await names()).toEqual([]);
      await expect(env.tienda.catalog.get(CARLA, id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect(await env.tienda.catalog.cart(CARLA, [variants[0]!.id])).toEqual([]);
    };
    await env.tienda.seller.setActive(ANA, id, false);
    await hidden();
    await env.tienda.seller.setActive(ANA, id, true);
    expect(await names()).toEqual(['Taza de barro']);
    await env.tienda.moderation.remove('producto', id);
    // Quien vende no puede saltarse la retirada.
    await env.tienda.seller.setActive(ANA, id, true);
    await hidden();
    await env.tienda.moderation.restore('producto', id);
    expect(await names()).toEqual(['Taza de barro']);
  });

  test('la tienda de una cuenta congelada, restringida o cerrada no vende hasta que vuelve', async () => {
    const shop = await env.openShop(ANA, 'Barro y Sal');
    const { id, variants } = await env.sell(ANA);
    const { catalog } = env.tienda;
    env.inactive.add(ANA);
    expect(await names()).toEqual([]);
    expect(await catalog.cart(CARLA, [variants[0]!.id])).toEqual([]);
    await expect(catalog.get(CARLA, id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(catalog.shop(CARLA, shop.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      env.buy(env.order([{ variantId: variants[0]!.id, quantity: 1 }], 1_200)),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await catalog.promoted({ ids: [id] })).toEqual([]);
    // Quien vende sigue viendo lo suyo.
    expect((await catalog.shop(ANA, shop.id)).mine).toBe(true);
    env.inactive.delete(ANA);
    expect(await names()).toEqual(['Taza de barro']);
  });

  test('una página entera de una cuenta con una medida no esconde lo que hay detrás (RES-05)', async () => {
    await env.openShop(BLAI, 'Moda Nord');
    await env.sell(BLAI, { name: 'Bufanda' });
    env.later(1_000);
    await env.openShop(ANA, 'Barro y Sal');
    for (let i = 0; i < 20; i += 1) await env.sell(ANA, { name: `Taza ${i}` });
    env.inactive.add(ANA);
    expect(await names()).toEqual(['Bufanda']);
  });
});

describe('Vender', () => {
  test('hace falta estar verificado, y cada cuenta solo toca lo suyo', async () => {
    await expect(env.openShop(DANI, 'Sin verificar')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await env.openShop(ANA, 'Barro y Sal');
    await env.openShop(BLAI, 'Moda Nord');
    const mine = await env.sell(ANA);
    await expect(env.tienda.seller.setActive(BLAI, mine.id, false)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(env.sell(BLAI, { photoIds: mine.photoIds })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });

  test('editar conserva las opciones que siguen, quita las demás y no acepta ajenas', async () => {
    await env.openShop(ANA, 'Barro y Sal');
    const variants = [
      { name: 'S', stock: 1 },
      { name: 'M', stock: 2 },
    ];
    const product = await env.sell(ANA, { variants });
    const other = await env.sell(ANA);
    const { photoIds, category, priceCents } = product;
    const change = (options: { id?: string; name: string; stock: number }[]) =>
      env.tienda.seller.saveProduct(
        ANA,
        { name: 'Jersey', description: '', photoIds, category, priceCents, variants: options },
        product.id,
      );
    const [small] = product.variants;
    await change([
      { name: 'L', stock: 4 },
      { id: small!.id, name: 'S', stock: 9 },
    ]);
    const after = await env.tienda.catalog.get(CARLA, product.id);
    expect(after.variants.map(({ name, stock }) => [name, stock])).toEqual([
      ['L', 4],
      ['S', 9],
    ]);
    expect(after.variants[1]!.id).toBe(small!.id);
    await expect(
      change([{ id: other.variants[0]!.id, name: 'X', stock: 1 }]),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  test('las fotos sin publicar solo las ve su dueño y se borran al día siguiente', async () => {
    await env.openShop(ANA, 'Barro y Sal');
    const loose = await env.photo(ANA);
    const { photoId } = await env.sell(ANA);
    await expect(env.tienda.photos.open(CARLA, loose)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await env.tienda.photos.open(ANA, loose)).contentType).toBe('image/jpeg');
    expect((await env.tienda.photos.open(CARLA, photoId)).size).toBeGreaterThan(0);
    expect(await env.tienda.purgeUnusedPhotos()).toBe(0);
    env.later(2 * DAY);
    expect(await env.tienda.purgeUnusedPhotos()).toBe(1);
    await expect(env.tienda.photos.open(ANA, loose)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await env.tienda.photos.open(CARLA, photoId);
  });

  test('un producto ajeno se denuncia; el propio o uno que no existe, no', async () => {
    await env.openShop(ANA, 'Barro y Sal');
    const { id } = await env.sell(ANA);
    const { moderation } = env.tienda;
    const report = { reason: 'fraude', text: 'Es una copia' } as const;
    const filed = await moderation.report(CARLA, id, report);
    expect(filed.sellerId).toBe(ANA);
    expect(await moderation.evidence('producto', id, [filed.id])).toMatchObject({
      text: 'Taza de barro\n\nHecha a mano',
      told: ['Es una copia'],
    });
    for (const [who, what] of [
      [ANA, id],
      [CARLA, uuidv7()],
    ] as const) {
      await expect(moderation.report(who, what, report)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    }
  });
});
