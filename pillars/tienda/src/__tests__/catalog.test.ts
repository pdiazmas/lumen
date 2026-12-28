import { uuidv7 } from '@lumen/crypto';
import { ProductQuerySchema, type ProductInput } from '@lumen/contracts';
import { ANA, BLAI, CARLA, DANI, DAY, setupTienda, type TiendaEnv } from './harness';

let env: TiendaEnv;
let shopId: string;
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

  test('en lo recomendado no salen más de dos seguidos de la misma tienda', async () => {
    await env.openShop(ANA, 'Barro y Sal');
    await env.openShop(BLAI, 'Moda Nord');
    await env.sell(BLAI, { name: 'Camiseta' });
    for (const name of ['Taza', 'Plato', 'Bol']) await env.sell(ANA, { name });
    expect(await names()).toEqual(['Bol', 'Plato', 'Camiseta', 'Taza']);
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

  test('los gustos de la primera página valen para las demás, y al buscar manda el nombre', async () => {
    await env.openShop(ANA, 'Barro y Sal', 400);
    const lamp = await env.sell(ANA, { name: 'Lámpara', description: 'Va con la taza' });
    await env.buy(env.order([{ variantId: lamp.variants[0]!.id, quantity: 1 }], 2_400));
    const cup = await env.sell(ANA, { name: 'Taza azul', category: 'moda' });
    const query = { sort: 'recomendado', page: 0 } as const;
    const names = async (more: object) =>
      (await env.tienda.catalog.list(BLAI, { ...query, ...more })).products.map((p) => p.name);
    expect(await names({ q: 'taza' })).toEqual(['Taza azul', 'Lámpara']);
    await env.tienda.catalog.setSaved(BLAI, cup.id, true);
    expect(await names({})).toEqual(['Taza azul', 'Lámpara']);
    expect(await names({ taste: [] })).toEqual(['Lámpara', 'Taza azul']);
  });

  test('de vacaciones no vende nada, pero sigue atendiendo sus pedidos', async () => {
    await env.openShop(ANA, 'Barro y Sal', 400);
    const cup = await env.sell(ANA);
    const input = env.order([{ variantId: cup.variants[0]!.id, quantity: 1 }], 2_400);
    const [order] = await env.buy(input);
    await env.tienda.seller.pause(ANA, true);
    // Se ve y sigue guardado, pero no se puede comprar ni sale en la portada (R4A-16).
    const resting = { paused: true, soldOut: true };
    expect(await env.tienda.catalog.get(CARLA, cup.id)).toMatchObject({
      ...resting,
      variants: [{ stock: 0 }],
    });
    await env.tienda.catalog.setSaved(CARLA, cup.id, true);
    const list = (saved?: '1') =>
      env.tienda.catalog.list(CARLA, { sort: 'nuevo', page: 0, ...(saved && { saved }) });
    expect((await list('1')).products).toMatchObject([resting]);
    expect((await list()).products).toEqual([]);
    expect(await env.tienda.catalog.unsold(cup.shop.id)).toMatchObject([
      { why: 'vacaciones', product: { name: 'Taza de barro' } },
    ]);
    await expect(env.buy({ ...input, idempotencyKey: cup.id })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(await env.tienda.catalog.shop(CARLA, cup.shop.id)).toMatchObject({ paused: true });
    await env.tienda.seller.ship(ANA, order!.id, '');
    await env.tienda.seller.pause(ANA, false);
    expect((await env.tienda.catalog.get(CARLA, cup.id)).name).toBe('Taza de barro');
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

  test('se busca sin tildes, por palabras sueltas y en singular o plural', async () => {
    await env.openShop(ANA, 'Barro y Sal');
    await env.sell(ANA, { name: 'Lámpara de mesa', description: 'Con luz cálida' });
    await env.sell(ANA, { name: 'Taza' });
    for (const q of ['lampara', 'mesa lámpara', 'LÁMPARAS', 'calida', 'barro lampara'])
      expect(await names({ q })).toEqual(['Lámpara de mesa']);
    expect(await names({ q: 'lampara azul' })).toEqual([]);
  });

  test('se filtra por precio y envío, y lo barato cuenta el envío', async () => {
    await env.openShop(ANA, 'Barro y Sal');
    await env.openShop(BLAI, 'Moda Nord', 2_900);
    await env.sell(ANA, { name: 'Taza', priceCents: 1_500 });
    await env.sell(BLAI, { name: 'Gancho', priceCents: 100 });
    expect(await names({ sort: 'barato' })).toEqual(['Taza', 'Gancho']);
    expect(await names({ freeShipping: '1' })).toEqual(['Taza']);
    expect(await names({ maxPriceCents: '1000' })).toEqual(['Gancho']);
  });

  test('lo agotado va al final y vuelve a su sitio al reponerlo', async () => {
    await env.openShop(ANA, 'Barro y Sal');
    const plate = await env.sell(ANA, { name: 'Plato' });
    const cup = await env.sell(ANA, { name: 'Taza', variants: [{ name: '', stock: 1 }] });
    const line = { variantId: cup.variants[0]!.id, quantity: 1 };
    const [order] = await env.buy(env.order([line], 2_000));
    expect(await names()).toEqual(['Plato', 'Taza']);
    expect((await env.tienda.catalog.get(CARLA, cup.id)).soldOut).toBe(true);
    await env.tienda.orders.cancel(CARLA, order!.id);
    expect((await env.tienda.catalog.get(CARLA, cup.id)).soldOut).toBe(false);
    expect((await env.tienda.catalog.get(CARLA, plate.id)).soldOut).toBe(false);
  });

  test.each([
    ['con un bloqueo', () => env.people.blocks.set(CARLA, [ANA])],
    ['de una cuenta con una medida', () => env.people.banned.add(ANA)],
    ['retirada por moderación', () => env.tienda.moderation.remove('tienda', shopId)],
  ])('la tienda %s no se ve ni se le compra', async (_why, hide) => {
    shopId = (await env.openShop(ANA, 'Barro y Sal')).id;
    const { id, variants } = await env.sell(ANA);
    await hide();
    const { catalog } = env.tienda;
    expect(await names()).toEqual([]);
    expect(await catalog.cart(CARLA, [variants[0]!.id])).toEqual([]);
    await expect(catalog.get(CARLA, id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(catalog.shop(CARLA, shopId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const line = { variantId: variants[0]!.id, quantity: 1 };
    await expect(env.buy(env.order([line], 2_000))).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  test('la tienda de una cuenta congelada, restringida o cerrada no vende hasta que vuelve', async () => {
    const shop = await env.openShop(ANA, 'Barro y Sal');
    const { id, variants } = await env.sell(ANA);
    const { catalog } = env.tienda;
    env.people.banned.add(ANA);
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
    env.people.banned.delete(ANA);
    expect(await names()).toEqual(['Taza de barro']);
  });

  test('una página entera de una cuenta con una medida no esconde lo que hay detrás (RES-05)', async () => {
    await env.openShop(BLAI, 'Moda Nord');
    await env.sell(BLAI, { name: 'Bufanda' });
    env.later(1_000);
    await env.openShop(ANA, 'Barro y Sal');
    for (let i = 0; i < 20; i += 1) await env.sell(ANA, { name: `Taza ${i}` });
    env.people.banned.add(ANA);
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
      env.tienda.seller.saveProduct(ANA, product.id, {
        name: 'Jersey',
        description: '',
        photoIds,
        category,
        priceCents,
        variants: options,
      });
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

  test('guardar no pisa lo que se ha vendido mientras se editaba', async () => {
    await env.openShop(ANA, 'Barro y Sal');
    const cup = await env.sell(ANA);
    const [variant] = cup.variants;
    await env.buy(env.order([{ variantId: variant!.id, quantity: 2 }], 4_000));
    const save = (stock: number) =>
      env.tienda.seller.saveProduct(ANA, cup.id, {
        ...{ name: cup.name, description: 'Otra', category: cup.category },
        ...{ priceCents: cup.priceCents, photoIds: cup.photoIds },
        variants: [{ id: variant!.id, name: '', stock, seenStock: 5 }],
      });
    const left = async () => (await env.tienda.catalog.get(CARLA, cup.id)).variants[0]!.stock;
    await save(5);
    expect(await left()).toBe(3);
    // Al revés, añadir diez a las cinco que veía deja trece.
    await env.tienda.seller.setActive(ANA, cup.id, true);
    await save(3);
    expect(await left()).toBe(1);
  });

  test('repetir un guardado que se cortó no suma existencias', async () => {
    await env.openShop(ANA, 'Barro y Sal');
    const cup = await env.sell(ANA);
    const [variant] = cup.variants;
    const save = (stock: number, seenStock: number, saveKey: string) =>
      env.tienda.seller.saveProduct(ANA, cup.id, {
        ...{ name: cup.name, description: '', category: cup.category },
        ...{ priceCents: cup.priceCents, photoIds: cup.photoIds, saveKey },
        variants: [{ id: variant!.id, name: '', stock, seenStock }],
      });
    const left = async () => (await env.tienda.catalog.get(CARLA, cup.id)).variants[0]!.stock;
    const key = uuidv7();
    await save(8, 5, key);
    await save(8, 5, key);
    expect(await left()).toBe(8);
    await save(6, 8, uuidv7());
    expect(await left()).toBe(6);
  });

  test('guardar a la vez dos veces el mismo producto nuevo lo crea una sola (R6A-04)', async () => {
    await env.openShop(ANA, 'Barro');
    const id = uuidv7();
    const input = {
      ...{ name: 'Jarra', description: '', category: 'hogar' as const, priceCents: 1_500 },
      photoIds: [await env.photo(ANA)],
      ...{ variants: [{ name: '', stock: 3 }], saveKey: uuidv7() },
    };
    const save = () => env.tienda.seller.saveProduct(ANA, id, input);
    await Promise.all([save(), save()]);
    expect((await env.tienda.seller.product(ANA, id)).variants).toMatchObject([{ stock: 3 }]);
  });

  test('con ventas, un producto no se convierte en otro ni en varios pasos', async () => {
    await env.openShop(ANA, 'Barro y Sal');
    const cup = await env.sell(ANA);
    const save = (change: Partial<ProductInput>) =>
      env.tienda.seller.saveProduct(ANA, cup.id, {
        ...{ name: cup.name, description: '', category: cup.category, photoIds: cup.photoIds },
        ...{ priceCents: 2_000, variants: [{ id: cup.variants[0]!.id, name: '', stock: 5 }] },
        ...change,
      });
    // Sin ventas aún se puede corregir todo.
    await save({ category: 'artesania' });
    await save({});
    await env.buy(env.order([{ variantId: cup.variants[0]!.id, quantity: 1 }], 2_000));
    const conflict = { code: 'CONFLICT' };
    await expect(save({ category: 'moda' })).rejects.toMatchObject(conflict);
    // Corregir el nombre con la misma portada, o las fotos con el mismo nombre, sí.
    await save({ name: 'Taza azul' });
    const photoIds = [await env.photo(ANA)];
    await expect(save({ name: 'Taza azul', photoIds })).rejects.toMatchObject(conflict);
    await save({ photoIds });
    await expect(save({ name: 'Portátil', photoIds })).rejects.toMatchObject(conflict);
  });

  test('una app sin la dirección de devolución no borra la que había', async () => {
    await env.openShop(ANA, 'Barro y Sal');
    const shop = { name: 'Barro', description: '', shippingCents: 0, dispatchDays: 1 };
    await env.tienda.seller.saveShop(ANA, { ...shop, returnAddress: '' });
    expect((await env.tienda.seller.panel(ANA)).returnAddress).toBe('Carrer Forn 3, Lleida');
  });

  test('sin cuenta donde cobrar no se vende, pero sí se puede parar de vender', async () => {
    await env.openShop(ANA, 'Barro y Sal');
    const { id } = await env.sell(ANA);
    env.people.noAccount.add(ANA);
    await expect(env.sell(ANA)).rejects.toMatchObject({ code: 'ACCOUNT_NOT_FOUND' });
    await env.tienda.seller.setActive(ANA, id, false);
    await expect(env.tienda.seller.setActive(ANA, id, true)).rejects.toMatchObject({
      code: 'ACCOUNT_NOT_FOUND',
    });
    expect((await env.tienda.seller.panel(ANA)).needs).toBe('cuenta');
    expect((await env.tienda.seller.panel(DANI)).needs).toBe('identidad');
  });

  test('las fotos de un producto retirado no se vuelven a publicar', async () => {
    await env.openShop(ANA, 'Barro y Sal');
    const fake = await env.sell(ANA);
    await env.tienda.moderation.remove('producto', fake.id);
    await expect(env.sell(ANA, { photoIds: fake.photoIds })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(env.photo(CARLA)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  test('la foto de algo vendido y retirado no vuelve a verse: ni cambiándola ni al irse la tienda', async () => {
    await env.openShop(ANA, 'Barro y Sal');
    const fake = await env.sell(ANA);
    await env.buy(env.order([{ variantId: fake.variants[0]!.id, quantity: 1 }], 2_000));
    const hidden = () =>
      expect(env.tienda.photos.open(CARLA, fake.photoId)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    await env.tienda.moderation.remove('producto', fake.id);
    await hidden();
    const { category, priceCents } = fake;
    const other = await env.photo(ANA);
    await expect(
      env.tienda.seller.saveProduct(ANA, fake.id, {
        name: 'Otra cosa',
        description: '',
        category,
        priceCents,
        photoIds: [other],
        variants: [{ name: '', stock: 1 }],
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await env.tienda.purgeAccount(ANA);
    await hidden();
  });

  test('si quien denunció se da de baja queda la foto que vio, treinta días y sin su motivo', async () => {
    await env.openShop(ANA, 'Barro y Sal');
    const { id, photoId, category, priceCents } = await env.sell(ANA);
    const { moderation } = env.tienda;
    const report = { reason: 'fraude', text: 'Es una copia' } as const;
    const filed = await moderation.report(CARLA, 'producto', id, report);
    await env.tienda.seller.saveProduct(ANA, id, {
      name: 'Plato',
      description: '',
      category,
      priceCents,
      photoIds: [await env.photo(ANA)],
      variants: [{ name: '', stock: 1 }],
    });
    await env.tienda.purgeAccount(CARLA);
    const proof = await moderation.evidence('producto', id, [filed.id]);
    // Y retirado el producto, tampoco se publica en otro.
    await moderation.remove('producto', id);
    await expect(env.sell(ANA, { photoIds: [photoId] })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(proof.told).toEqual([]);
    expect(proof.mediaIds).toContain(photoId);
    env.later(31 * DAY);
    await moderation.purgeExpired(async (refs) => new Set(refs));
    expect((await moderation.evidence('producto', id, [filed.id])).mediaIds).toHaveLength(2);
    await moderation.purgeExpired(async () => new Set());
    expect((await moderation.evidence('producto', id, [filed.id])).mediaIds).toHaveLength(1);
  });

  test('si la tienda se da de baja con una denuncia abierta, el equipo aún ve la foto', async () => {
    await env.openShop(ANA, 'Barro y Sal');
    const { id, photoId } = await env.sell(ANA);
    const report = { reason: 'fraude', text: '' } as const;
    await env.tienda.moderation.report(CARLA, 'producto', id, report);
    await env.tienda.purgeAccount(ANA);
    const open = () => env.tienda.moderation.openEvidence(photoId);
    expect((await open()).size).toBeGreaterThan(0);
    env.later(31 * DAY);
    await env.tienda.moderation.purgeExpired(async () => new Set());
    await env.tienda.purgeUnusedPhotos();
    await expect(open()).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  test('las fotos tienen una versión pequeña para las listas', async () => {
    await env.openShop(ANA, 'Barro y Sal');
    const { photoId } = await env.sell(ANA);
    const small = await env.tienda.photos.open(CARLA, photoId, true);
    expect(small.size).toBeGreaterThan(0);
    // Una foto ya comprada sigue viéndose en el pedido cuando la tienda se da de baja.
    const other = await env.sell(ANA);
    await env.buy(env.order([{ variantId: other.variants[0]!.id, quantity: 1 }], 2_000));
    await env.tienda.purgeAccount(ANA);
    await env.tienda.photos.open(CARLA, other.photoId);
    await expect(env.tienda.photos.open(CARLA, photoId)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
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
    const filed = await moderation.report(CARLA, 'producto', id, report);
    expect(filed.accountId).toBe(ANA);
    expect(await moderation.evidence('producto', id, [filed.id])).toMatchObject({
      text: 'Taza de barro\n\nHecha a mano',
      told: ['Es una copia'],
    });
    // Lo que decía al denunciarlo ya lo guarda moderación: aquí se lee lo de ahora.
    const { photoIds, category, priceCents } = await env.tienda.catalog.get(CARLA, id);
    const fields = { photoIds, category, priceCents, description: '' };
    const variants = [{ name: '', stock: 1 }];
    await env.tienda.seller.saveProduct(ANA, id, { ...fields, name: 'Plato', variants });
    expect(await moderation.evidence('producto', id, [filed.id])).toMatchObject({
      text: 'Plato',
      told: ['Es una copia'],
    });
    for (const [who, what] of [
      [ANA, id],
      [CARLA, uuidv7()],
    ] as const) {
      await expect(moderation.report(who, 'producto', what, report)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    }
  });
});
