import { buildOpenApi } from '../openapi';
import { citasAppHarness } from '../testing/citas-app';

/**
 * Fuzzing de las APIs (SEC-03): cada ruta del contrato OpenAPI recibe entradas mal formadas, con y
 * sin sesión, y ninguna puede responder con un error del servidor (5xx) ni devolver detalles
 * internos. Las entradas son fijas para que un fallo se pueda repetir.
 */
const BODIES: string[] = [
  'null',
  '[]',
  '"texto"',
  '42',
  '{"a":',
  '{"__proto__":{"admin":true},"constructor":{"prototype":{"admin":true}}}',
  JSON.stringify({ id: "' OR 1=1 --", text: '<script>alert(1)</script>', amount: -1 }),
  JSON.stringify({ nested: { deep: { deeper: Array.from({ length: 50 }, () => ({ a: 1 })) } } }),
  JSON.stringify({ text: '\u0000\u202e 🙂'.repeat(200) }),
  JSON.stringify({ limit: Number.MAX_SAFE_INTEGER, cursor: '../../etc/passwd', page: -1 }),
];
const IDS = [
  'no-es-un-id',
  '00000000-0000-0000-0000-000000000000',
  '%00',
  '..%2F..%2F',
  'a'.repeat(300),
];
/** Rastros de detalles internos en una respuesta de error. */
const LEAKS = /\bstack\b|at \w+ \(|\bSELECT\b|drizzle|postgres|TypeError|ReferenceError/i;

describe('fuzzing de las APIs (SEC-03)', () => {
  const { start, http, user, verify, staffAuth } = citasAppHarness();

  test('ninguna ruta del contrato responde 5xx ni filtra detalles con entradas hostiles', async () => {
    await start('', {
      moderation: true,
      support: true,
      analytics: true,
      social: true,
      messaging: true,
      banco: true,
      comida: true,
      tienda: true,
      trabajo: true,
    });
    const routes = Object.entries(buildOpenApi().paths ?? {}).flatMap(([path, item]) =>
      (['get', 'post', 'put', 'delete'] as const)
        .filter((method) => item?.[method])
        .map((method) => ({ method, path })),
    );
    expect(routes.length).toBeGreaterThan(100);

    const failures: string[] = [];
    let people = 0;
    // Verificada: sin ello, Banco, Citas y Trabajo contestan 403 antes de mirar la entrada (COD-03).
    const newcomer = async () => {
      const { auth } = await user(`fuzz${people++}`);
      await verify(auth);
      return auth;
    };
    let auth = await newcomer();
    const staff = [await staffAuth('operaciones'), await staffAuth('seguridad')];
    const unreached: string[] = [];
    for (const { method, path } of routes) {
      // Si una ruta ha borrado la cuenta o cerrado la sesión, las demás se prueban con otra persona.
      if ((await http().get('/v1/account').set(auth)).status !== 200) auth = await newcomer();
      const sessions = path.startsWith('/v1/admin/') ? staff : [auth];
      let reached = false;
      for (const [i, body] of BODIES.entries()) {
        const id = IDS[i % IDS.length]!;
        const url =
          path.replace(/\{[^}]+\}/g, encodeURIComponent(id)) + `?q=${encodeURIComponent(id)}`;
        // Sin sesión basta una vez por ruta: el guardia responde antes de mirar la entrada.
        for (const headers of i === 0 ? [...sessions, {}] : sessions) {
          const call = http()[method](url);
          const res = await call
            .set(headers)
            .set('x-lumen-city', id)
            .set('Content-Type', 'application/json')
            .send(body);
          if (res.status >= 500 || (res.status >= 400 && LEAKS.test(res.text)))
            failures.push(`${method.toUpperCase()} ${url} → ${res.status}`);
          if (![401, 403].includes(res.status)) reached = true;
        }
      }
      if (!reached) unreached.push(`${method} ${path}`);
    }
    expect(failures).toEqual([]);
    // Y todas llegan a mirar la entrada: ninguna se queda en la puerta.
    expect(unreached).toEqual([]);
    // Crece con cada ruta nueva del contrato: ya son varios miles de peticiones.
  }, 240_000);
});
