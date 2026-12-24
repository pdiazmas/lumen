import { loggedPath } from './logging';

const ID = '01900000-0000-7000-8000-000000000001';

describe('ruta que se registra de cada petición (SEC-22)', () => {
  test('sin consulta y, en Citas, sin los ids de a quién se mira', () => {
    expect(loggedPath(`/v1/citas/profiles/${ID}?x=1`)).toBe('/v1/citas/profiles/:id');
    expect(loggedPath(`/v1/citas/matches/${ID}`)).toBe('/v1/citas/matches/:id');
    expect(loggedPath('/v1/citas/matches/ids')).toBe('/v1/citas/matches/ids');
    expect(loggedPath(`/v1/social/posts/${ID}`)).toBe(`/v1/social/posts/${ID}`);
  });
});
