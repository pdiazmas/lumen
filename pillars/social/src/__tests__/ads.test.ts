import { Readable } from 'node:stream';
import { REELS_PER_AD, type AdProduct } from '@lumen/contracts';
import { PEOPLE, syntheticVideo } from '../testing';
import { HOUR, socialHarness } from './harness';

const { marta: MARTA, laia: LAIA, jordi: JORDI } = PEOPLE;
const { social, later } = socialHarness();

const id = (n: number) => `01900000-0000-7000-8000-0000000005${String(n).padStart(2, '0')}`;
const VENUE = id(1);
const product = (n: number): AdProduct => ({
  id: id(n),
  name: `Plato ${n}`,
  priceCents: 890,
  venueId: VENUE,
  venueName: 'Forno Ponent',
  kind: 'plato' as const,
});
const MENU = [product(10), product(11), product(12)];
const venue = (products = MENU, kind: AdProduct['kind'] = 'plato') => ({
  id: VENUE,
  kind,
  products,
});

let source: Buffer;
beforeAll(async () => {
  source = await syntheticVideo(1);
});

/** Reel de `author` con el restaurante etiquetado (o sin él). */
const reel = async (author: string, caption = '', tagged = true) => {
  const media = await social().media.uploadVideo(author, Readable.from([source]), {
    filtro: 'normal',
    inicio: 0,
  });
  return social().posts.create(
    author,
    {
      mediaIds: [media.id],
      caption,
      location: null,
      hideLikes: false,
      aiGenerated: false,
      music: null,
    },
    tagged ? { kind: 'restaurante', id: VENUE, label: 'Forno Ponent' } : null,
  );
};
const advertise = async (author: string, n: number, caption = '') => {
  const post = await reel(author, caption);
  await social().ads.create(author, venue(), { postId: post.id, productId: id(n) });
  return post;
};
const adsFor = (viewer: string, { personalized = false, menu = MENU } = {}) =>
  social().ads.forReels(viewer, {
    personalized,
    products: async (ids) => menu.filter((item) => ids.includes(item.id)),
  });
const mine = (owner: string, menu = MENU) => social().ads.ofVenue(owner, venue(menu));

describe('Anuncios en Reels (EMP-06)', () => {
  test('salen con su producto y su ritmo, y no los ve quien los pone', async () => {
    const post = await advertise(LAIA, 10);
    const { ads, every } = await adsFor(MARTA);
    expect(every).toBe(REELS_PER_AD);
    expect(ads).toMatchObject([{ post: { id: post.id }, product: MENU[0], personalized: false }]);
    expect((await adsFor(LAIA)).ads).toEqual([]);
  });

  test('un anuncio visto descansa un día y uno oculto no vuelve', async () => {
    await advertise(LAIA, 10);
    const [ad] = (await adsFor(MARTA)).ads;
    for (const event of ['visto', 'visto', 'abierto', 'abierto'] as const)
      await social().ads.record(MARTA, ad!.id, event);
    expect((await adsFor(MARTA)).ads).toEqual([]);
    expect((await adsFor(JORDI)).ads).toHaveLength(1);
    later(25 * HOUR);
    expect((await adsFor(MARTA)).ads).toHaveLength(1);
    await social().ads.record(MARTA, ad!.id, 'oculto');
    later(25 * HOUR);
    expect((await adsFor(MARTA)).ads).toEqual([]);
    // Lo que mira el propio negocio no infla sus cifras.
    await social().ads.record(LAIA, ad!.id, 'visto');
    expect((await mine(LAIA)).ads).toMatchObject([{ views: 1, opens: 1 }]);
  });

  test('con permiso mandan los gustos; sin él no se usan', async () => {
    const liked = await advertise(LAIA, 10, 'Pizza #pizza');
    const other = await advertise(LAIA, 11, 'Sushi #sushi');
    const taste = await reel(JORDI, 'Mi horno #pizza', false);
    await social().interactions.like(MARTA, taste.id);
    await social().saves.save(MARTA, taste.id, null);
    const { ads } = await adsFor(MARTA, { personalized: true });
    expect(ads.map((ad) => ad.post.id)).toEqual([liked.id, other.id]);
    // Solo se dice que es por sus gustos donde sus gustos han contado.
    expect(ads.map((ad) => ad.personalized)).toEqual([true, false]);
    const before = (await adsFor(MARTA)).ads.map((ad) => ad.id);
    await social().recommendations.purge(MARTA);
    await social().interactions.unlike(MARTA, taste.id);
    expect((await adsFor(MARTA)).ads.map((ad) => ad.id)).toEqual(before);
  });

  test('no sale lo pausado, lo que no está a la venta ni lo de cuentas bloqueadas o retirado', async () => {
    const post = await advertise(LAIA, 10);
    expect((await adsFor(MARTA, { menu: [] })).ads).toEqual([]);
    const [ad] = (await mine(LAIA)).ads;
    await social().ads.setActive(LAIA, ad!.id, false);
    expect((await adsFor(MARTA)).ads).toEqual([]);
    await social().ads.setActive(LAIA, ad!.id, true);
    expect((await adsFor(MARTA)).ads).toHaveLength(1);
    await social().moderation.remove('publicacion', post.id);
    expect((await adsFor(MARTA)).ads).toEqual([]);
  });

  test('solo se anuncian reels propios con el restaurante etiquetado, y una vez por producto', async () => {
    const post = await advertise(LAIA, 10);
    const untagged = await reel(LAIA, '', false);
    const create = (owner: string, postId: string, n: number) =>
      social().ads.create(owner, venue(), { postId, productId: id(n) });
    // Repetir el alta no la duplica.
    await create(LAIA, post.id, 10);
    await expect(create(LAIA, untagged.id, 10)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(create(MARTA, post.id, 11)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const panel = await mine(LAIA, [product(11)]);
    expect(panel.reels.map((r) => r.id)).toEqual([post.id]);
    // El plato ya no se vende: el anuncio sigue en la lista, sin producto.
    expect(panel.ads).toMatchObject([{ product: null, active: true, state: 'sin-producto' }]);
    const adId = panel.ads[0]!.id;
    await expect(social().ads.setActive(MARTA, adId, false)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await social().ads.remove(MARTA, adId);
    expect((await mine(LAIA)).ads).toHaveLength(1);
    await social().ads.remove(LAIA, adId);
    expect((await mine(LAIA)).ads).toEqual([]);
  });

  test('la Tienda anuncia cualquier reel propio, y solo cuenta como venta lo que se abrió', async () => {
    const post = await reel(LAIA, '', false);
    const shop = venue(MENU, 'producto');
    const ad = { postId: post.id, productId: id(10) };
    await expect(
      social().ads.create(LAIA, shop, { ...ad, productId: id(99) }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await social().ads.create(LAIA, shop, ad);
    const adId = (await adsFor(MARTA)).ads[0]!.id;
    await social().ads.record(MARTA, adId, 'visto');
    const opened = (who: string) => social().ads.openedFor(who, [id(10)]);
    expect((await opened(MARTA)).size).toBe(0);
    await social().ads.record(MARTA, adId, 'abierto');
    expect((await opened(JORDI)).size).toBe(0);
    // Quitar el anuncio, o el reel, no evita la comisión de lo que ya trajo.
    await social().ads.remove(LAIA, adId);
    expect(await opened(MARTA)).toEqual(new Map([[id(10), adId]]));
    await social().posts.remove(LAIA, post.id);
    expect(await opened(MARTA)).toEqual(new Map([[id(10), adId]]));
    later(8 * 24 * HOUR);
    expect((await opened(MARTA)).size).toBe(0);
  });

  test('solo cuenta abrir lo que se enseña, y las cifras no bajan con el tiempo', async () => {
    await advertise(LAIA, 10);
    const adId = (await adsFor(MARTA)).ads[0]!.id;
    const count = async () => {
      const [ad] = (await mine(LAIA)).ads;
      return [ad!.views, ad!.opens];
    };
    await social().ads.record(MARTA, adId, 'abierto');
    expect(await count()).toEqual([0, 0]);
    await social().ads.record(MARTA, adId, 'visto');
    await social().ads.record(MARTA, adId, 'abierto');
    await social().ads.setActive(LAIA, adId, false);
    await social().ads.record(JORDI, adId, 'visto');
    await social().ads.record(JORDI, adId, 'abierto');
    expect(await count()).toEqual([2, 1]);
    later(91 * 24 * HOUR);
    await social().ads.purgeExpired();
    expect(await count()).toEqual([2, 1]);
    // Tampoco cuando alguien borra su cuenta.
    await social().ads.setActive(LAIA, adId, true);
    await social().ads.record(MARTA, adId, 'visto');
    await social().ads.purge(MARTA);
    expect(await count()).toEqual([3, 1]);
  });

  test('ocultar vale para el reel entero y para siempre, aunque se vuelva a anunciar', async () => {
    const post = await advertise(LAIA, 10);
    const [ad] = (await adsFor(MARTA)).ads;
    await social().ads.record(MARTA, ad!.id, 'oculto');
    await social().ads.remove(LAIA, ad!.id);
    for (const n of [10, 11])
      await social().ads.create(LAIA, venue(), { postId: post.id, productId: id(n) });
    expect((await mine(LAIA)).ads).toHaveLength(2);
    later(91 * 24 * HOUR);
    await social().ads.purgeExpired();
    expect((await adsFor(MARTA)).ads).toEqual([]);
    // Queda que lo ocultó, no cuándo lo vio (R3A-13).
    expect(await social().exportAccount(MARTA)).toMatchObject({
      adViews: [{ hidden: true, seenAt: null, openedAt: null }],
    });
    // El mismo reel no sale dos veces, aunque anuncie dos productos.
    expect((await adsFor(JORDI)).ads).toHaveLength(1);
  });

  test('un negocio con muchos anuncios no tapa a los demás', async () => {
    for (const n of [10, 11, 12]) await advertise(LAIA, n);
    const other = await reel(JORDI);
    await social().ads.create(JORDI, venue(), { postId: other.id, productId: id(10) });
    const authors = (await adsFor(MARTA)).ads.map((ad) => ad.post.author.accountId);
    expect(authors.filter((author) => author === LAIA)).toHaveLength(2);
    expect(authors).toContain(JORDI);
  });

  test('los temas delicados no eligen anuncios', async () => {
    await advertise(LAIA, 10, 'Menú #ramadan');
    const taste = await reel(JORDI, 'Hoy empieza #ramadan', false);
    await social().saves.save(MARTA, taste.id, null);
    const { ads } = await adsFor(MARTA, { personalized: true });
    expect(ads).toMatchObject([{ personalized: false }]);
  });

  test('las ventas de cada anuncio y por qué no sale', async () => {
    const post = await advertise(LAIA, 10);
    const [ad] = (await mine(LAIA)).ads;
    const sold = { sales: 2, salesCents: 1_780, commissionCents: 89 };
    const panel = await social().ads.ofVenue(LAIA, {
      ...venue(),
      salesOf: async ([adId]) => new Map([[adId!, sold]]),
    });
    expect(panel.ads).toMatchObject([{ ...sold, state: 'activo' }]);
    await social().ads.setActive(LAIA, ad!.id, false);
    expect((await mine(LAIA)).ads).toMatchObject([{ id: ad!.id, state: 'pausado', sales: 0 }]);
    await social().ads.setActive(LAIA, ad!.id, true);
    await social().posts.setArchived(LAIA, post.id, true);
    expect((await mine(LAIA)).ads).toMatchObject([{ state: 'sin-reel' }]);
  });

  test('lo que no se vende conserva su nombre y su motivo, y lo quitado se ve una semana', async () => {
    await advertise(LAIA, 10);
    const [, ...rest] = MENU;
    const offSale = [{ product: product(10), why: 'vacaciones' as const }];
    const paused = await social().ads.ofVenue(LAIA, { ...venue(rest), offSale });
    expect(paused.ads).toMatchObject([{ state: 'vacaciones', product: { name: 'Plato 10' } }]);
    await social().ads.remove(LAIA, paused.ads[0]!.id);
    expect(await mine(LAIA)).toMatchObject({ ads: [], stopped: [{ id: paused.ads[0]!.id }] });
    later(8 * 24 * HOUR);
    expect((await mine(LAIA)).stopped).toEqual([]);
  });

  test('al borrar el reel, el anuncio pasa a los de antes con sus cifras (R5A-04)', async () => {
    const post = await advertise(LAIA, 10);
    const [ad] = (await adsFor(MARTA)).ads;
    await social().ads.record(MARTA, ad!.id, 'visto');
    await social().ads.record(MARTA, ad!.id, 'abierto');
    await social().posts.remove(LAIA, post.id);
    expect(await mine(LAIA)).toMatchObject({ ads: [], stopped: [{ id: ad!.id, opens: 1 }] });
  });

  test('todo se va con la cuenta', async () => {
    await advertise(LAIA, 10);
    const [ad] = (await adsFor(MARTA)).ads;
    await social().ads.record(MARTA, ad!.id, 'oculto');
    expect(await social().exportAccount(MARTA)).toMatchObject({ adViews: [{ hidden: true }] });
    expect((await adsFor(JORDI)).ads).toHaveLength(1);
    await social().purgeAccount(LAIA);
    expect((await adsFor(JORDI)).ads).toEqual([]);
  });
});
