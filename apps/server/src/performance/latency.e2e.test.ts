import { citasAppHarness, PIXEL } from '../testing';

/**
 * Tiempo de respuesta de la API (NFR-03: menos de 300 ms en el percentil 95) y prueba de carga: 40
 * personas que se siguen y publican, y las lecturas más usadas de la versión de prueba.
 *
 * - Una petición tras otra: el tiempo de servicio de cada ruta, que es lo que fija NFR-03.
 * - 16 a la vez: ninguna falla con carga. Aquí todas las bases son PGlite en el mismo hilo, así que
 *   las peticiones hacen cola y la cifra es el peor caso; se registra para ver su evolución.
 */
const PEOPLE = 40;
const REQUESTS_PER_ROUTE = 160;
const P95_BUDGET_MS = 300;

type Person = { accountId: string; auth: Record<string, string>; username: string };

function percentile(samples: number[], p: number) {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
}

/** Lanza `total` peticiones, `concurrency` a la vez, y devuelve la duración de cada una. */
async function load(total: number, concurrency: number, call: (i: number) => Promise<Response>) {
  const samples: number[] = [];
  let next = 0;
  const worker = async () => {
    while (next < total) {
      const i = next++;
      const started = performance.now();
      const response = await call(i);
      await response.arrayBuffer();
      samples.push(performance.now() - started);
      if (response.status !== 200) throw new Error(`respuesta ${response.status} en la carga`);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return samples;
}

describe('tiempo de respuesta de la API (NFR-03)', () => {
  const { start, http, seed, listen } = citasAppHarness();

  test(`p95 por debajo de ${P95_BUDGET_MS} ms en las lecturas principales y sin fallos con carga`, async () => {
    await start('social,tienda', { social: true, messaging: true });
    const people: Person[] = [];
    for (let i = 0; i < PEOPLE; i++) {
      const username = `carga${i}`;
      people.push({ ...(await seed(username)), username });
    }
    for (const [i, person] of people.entries()) {
      for (const other of [people[(i + 1) % PEOPLE]!, people[(i + 7) % PEOPLE]!]) {
        await http().post(`/v1/social/follows/${other.accountId}`).set(person.auth).expect(201);
      }
      const media = await http()
        .put('/v1/social/media')
        .set(person.auth)
        .set('Content-Type', 'application/octet-stream')
        .send(PIXEL)
        .expect(200);
      await http()
        .post('/v1/social/posts')
        .set(person.auth)
        .send({
          mediaIds: [media.body.id],
          caption: `Publicación de prueba ${i} #lumen`,
          location: null,
          hideLikes: false,
          aiGenerated: false,
          music: null,
        })
        .expect(201);
    }

    const base = await listen();
    const routes: Record<string, (p: Person, i: number) => string> = {
      cuenta: () => '/v1/account',
      inicio: () => '/v1/home',
      avisos: () => '/v1/notices',
      feed: () => '/v1/social/feed?mode=para-ti',
      perfil: (_, i) => `/v1/social/profiles/carga${(i * 3) % PEOPLE}`,
      explorar: () => '/v1/social/explore',
    };
    const measure = async (concurrency: number) => {
      const report: Record<string, { p50: number; p95: number }> = {};
      for (const [name, path] of Object.entries(routes)) {
        const samples = await load(REQUESTS_PER_ROUTE, concurrency, (i) => {
          const person = people[i % PEOPLE]!;
          return fetch(base + path(person, i), { headers: person.auth });
        });
        report[name] = {
          p50: Math.round(percentile(samples, 50)),
          p95: Math.round(percentile(samples, 95)),
        };
      }
      console.warn(`Latencia con ${concurrency} a la vez (ms):`, JSON.stringify(report));
      return report;
    };

    const sequential = await measure(1);
    for (const [name, { p95 }] of Object.entries(sequential)) {
      expect({ name, p95: Math.min(p95, P95_BUDGET_MS) }).toEqual({ name, p95 });
    }
    await measure(16);
  }, 180_000);
});
