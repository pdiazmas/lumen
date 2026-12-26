import { routeOf } from './logging';

const ID = '01900000-0000-7000-8000-000000000001';

test('la ruta que se registra va sin consulta y sin decir a quién se mira (SEC-22, PRI-16)', () => {
  expect(routeOf(`/v1/citas/profiles/${ID}?x=1`)).toBe('/v1/citas/profiles/:usuario');
  expect(routeOf(`/v1/citas/matches/${ID}`)).toBe('/v1/citas/matches/:id');
  expect(routeOf('/v1/citas/matches/ids')).toBe('/v1/citas/matches/ids');
  expect(routeOf(`/v1/social/posts/${ID}`)).toBe('/v1/social/posts/:id');
});
