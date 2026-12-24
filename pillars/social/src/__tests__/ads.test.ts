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
    await social().ads.record(MARTA, ad!.id, 'visto');
    await social().ads.record(MARTA, ad!.id, 'abierto');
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
    expect(ads.every((ad) => ad.personalized)).toBe(true);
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
    await expect(create(LAIA, post.id, 10)).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(create(LAIA, untagged.id, 10)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(create(MARTA, post.id, 11)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const panel = await mine(LAIA, [product(11)]);
    expect(panel.reels.map((r) => r.id)).toEqual([post.id]);
    // El plato ya no se vende: el anuncio sigue en la lista, sin producto.
    expect(panel.ads).toMatchObject([{ product: null, active: true }]);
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
    expect((await social().ads.openedBy(MARTA, [adId])).size).toBe(0);
    await social().ads.record(MARTA, adId, 'abierto');
    expect(await social().ads.openedBy(MARTA, [adId])).toEqual(new Map([[adId, id(10)]]));
    expect((await social().ads.openedBy(JORDI, [adId])).size).toBe(0);
  });

  test('lo visto se olvida a los 90 días y todo se va con la cuenta', async () => {
    await advertise(LAIA, 10);
    const [ad] = (await adsFor(MARTA)).ads;
    await social().ads.record(MARTA, ad!.id, 'oculto');
    expect(await social().exportAccount(MARTA)).toMatchObject({ adViews: [{ hidden: true }] });
    later(91 * 24 * HOUR);
    await social().ads.purgeExpired();
    expect((await adsFor(MARTA)).ads).toHaveLength(1);
    await social().purgeAccount(LAIA);
    expect((await adsFor(MARTA)).ads).toEqual([]);
  });
});
