import { syntheticVideo } from '@lumen/social/testing';
import { citasAppHarness } from '../testing/citas-app';
import { FOOD_BUSINESS } from '../testing/negocio';
import { FlagService } from '@lumen/flags';
import { REEL_ADS_FLAG } from './ads.controller';

const VENUE = {
  name: 'Forn de Laia',
  cuisine: 'italiana',
  priceLevel: 2,
  description: 'Pizza de forn de llenya',
  address: 'Carrer Major 3, Lleida',
  prepMinutes: 20,
  deliveryFeeCents: 0,
  delivery: true,
  pickup: true,
  opensAt: '00:00',
  closesAt: '00:00',
  seats: 0,
  business: FOOD_BUSINESS,
};
const DISH = {
  section: 'Pizzas',
  name: 'Margarita',
  description: 'Tomate y mozzarella',
  priceCents: 890,
  allergens: ['gluten', 'lacteos'],
  traces: [],
  diets: [],
};

describe('rutas de los anuncios en Reels (EMP-06)', () => {
  const { start, http, user, verify, service } = citasAppHarness();

  /** Laia con un restaurante, un plato y un reel suyo que lo etiqueta. */
  const advertiser = async () => {
    await start('', { comida: true, social: true });
    const laia = await user('laiagiro');
    await verify(laia.auth);
    const post = (path: string, body: object) => http().post(path).set(laia.auth).send(body);
    const venue = (await post('/v1/comida/owner/restaurants', VENUE).expect(201)).body;
    const base = `/v1/comida/owner/restaurants/${venue.id}`;
    const dish = (await post(`${base}/dishes`, DISH).expect(201)).body;
    const video = await http()
      .put('/v1/social/media/video?filtro=normal&inicio=0')
      .set(laia.auth)
      .set('Content-Type', 'application/octet-stream')
      .send(await syntheticVideo(1))
      .expect(200);
    const reel = await post('/v1/social/posts', {
      mediaIds: [video.body.id],
      caption: 'Recién salida del horno #pizza',
      location: null,
      hideLikes: false,
      aiGenerated: false,
      music: null,
      lumenTag: { kind: 'restaurante', id: venue.id },
    }).expect(201);
    return {
      laia,
      ads: `/v1/social/venues/${venue.id}/ads`,
      body: { postId: reel.body.id, productId: dish.id },
      base,
    };
  };

  test('el negocio anuncia un plato y sale en los reels de otra persona', async () => {
    const { laia, ads, body, base } = await advertiser();
    const marta = await user('martasoler');
    // Quien no gestiona el restaurante no ve ni crea sus anuncios.
    await http().get(ads).set(marta.auth).expect(404);
    await http().post(ads).set(marta.auth).send(body).expect(404);
    await http()
      .post(ads)
      .set(laia.auth)
      .send({ ...body, productId: body.postId })
      .expect(404);
    await http()
      .post(ads)
      .set(laia.auth)
      .send({ ...body, precio: 1 })
      .expect(400);
    await http().post(ads).set(laia.auth).send(body).expect(204);

    const forMarta = () => http().get('/v1/social/reels/ads').set(marta.auth).expect(200);
    const first = await forMarta();
    expect(first.body).toMatchObject({
      every: 8,
      ads: [{ personalized: false, product: { name: 'Margarita', priceCents: 890 } }],
    });
    // Solo con su permiso se eligen por sus gustos (NUC-24).
    await http()
      .put('/v1/consents')
      .set(marta.auth)
      .send({ decisions: [{ purpose: 'ads', granted: true }] })
      .expect(200);
    // Y solo se dice cuando de verdad han contado.
    expect((await forMarta()).body.ads[0].personalized).toBe(false);
    await http().post(`/v1/social/posts/${body.postId}/like`).set(marta.auth);
    expect((await forMarta()).body.ads[0].personalized).toBe(true);

    const [{ id }] = first.body.ads;
    const event = `/v1/social/ads/${id}/events`;
    await http().post(event).set(marta.auth).send({ event: 'comprado' }).expect(400);
    await http().post(event).set(marta.auth).send({ event: 'visto' }).expect(204);
    expect((await forMarta()).body.ads).toEqual([]);
    const seen = await http().get(ads).set(laia.auth).expect(200);
    expect(seen.body.ads).toMatchObject([{ views: 1, opens: 0, active: true }]);
    // Con el restaurante en pausa o el plato agotado no sale, y se dice por qué (R7B-07).
    const stateNow = async () =>
      (await http().get(ads).set(laia.auth).set('X-Lumen-App', '2').expect(200)).body.ads;
    await http().put(`${base}/pause`).set(laia.auth).send({ paused: true }).expect(204);
    expect(await stateNow()).toMatchObject([{ state: 'vacaciones' }]);
    await http()
      .put(`/v1/comida/owner/dishes/${body.productId}/availability`)
      .set(laia.auth)
      .send({ available: false })
      .expect(204);
    expect(await stateNow()).toMatchObject([{ state: 'agotado', product: { name: 'Margarita' } }]);
    await http().put(`/v1/social/ads/${id}`).set(marta.auth).send({ active: false }).expect(404);
    await http().delete(`/v1/social/ads/${id}`).set(laia.auth).expect(204);
    await http().get('/v1/social/reels/ads').expect(401);
  });

  test('con el restaurante cerrado o el interruptor apagado no hay anuncios', async () => {
    const { laia, ads, body, base } = await advertiser();
    const marta = await user('martasoler');
    await http().post(ads).set(laia.auth).send(body).expect(204);
    const count = async () =>
      (await http().get('/v1/social/reels/ads').set(marta.auth).expect(200)).body.ads.length;
    expect(await count()).toBe(1);
    // En las pruebas de Comida siempre es mediodía: a esa hora, uno de cenas está cerrado.
    await http()
      .put(`${base}/venue`)
      .set(laia.auth)
      .send({ ...VENUE, opensAt: '20:00', closesAt: '23:00' })
      .expect(204);
    expect(await count()).toBe(0);
    await http()
      .put(`${base}/venue`)
      .set(laia.auth)
      .send({ ...VENUE, opensAt: '00:00', closesAt: '00:00' })
      .expect(204);
    expect(await count()).toBe(1);
    service<FlagService>(FlagService as never).kill(REEL_ADS_FLAG);
    expect(await count()).toBe(0);
    await http().get(ads).set(laia.auth).expect(404);
  });
});
