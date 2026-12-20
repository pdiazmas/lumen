import type { SocialProfileUpdate } from '@lumen/contracts';
import { setupSocial } from '../testing';

const MARTA = '01900000-0000-7000-8000-000000000001';
const LAIA = '01900000-0000-7000-8000-000000000002';
const JORDI = '01900000-0000-7000-8000-000000000003';
const AINA = '01900000-0000-7000-8000-000000000004';

let env: Awaited<ReturnType<typeof setupSocial>>;
const social = () => env.social;

beforeEach(async () => {
  env = await setupSocial();
  env.identity.add(MARTA, 'martasoler', 'Marta Soler');
  env.identity.add(LAIA, 'laiagiro', 'Laia Giró', true);
  env.identity.add(JORDI, 'jordimas', 'Jordi Mas');
  env.identity.add(AINA, 'ainapons', 'Aina Pons');
});
afterEach(() => env.close());

const update = (accountId: string, change: Partial<SocialProfileUpdate> = {}) =>
  social().profiles.update(accountId, {
    displayName: 'Laia Giró',
    bio: 'Lleida',
    link: null,
    private: false,
    showVerified: true,
    ...change,
  });

describe('Perfil social (SOC-01)', () => {
  test('el perfil propio empieza vacío y se edita con nombre, biografía y enlace', async () => {
    const empty = await social().profiles.own(MARTA);
    expect(empty).toMatchObject({ bio: '', link: null, private: false, own: true });
    expect(empty.counts).toEqual({ posts: 0, followers: 0, following: 0 });

    const edited = await social().profiles.update(MARTA, {
      displayName: 'Marta S.',
      bio: 'Lleida. Fotos, cocina y montaña.',
      link: 'https://lumen.app/martasoler',
      private: false,
      showVerified: true,
    });
    expect(edited).toMatchObject({
      displayName: 'Marta S.',
      bio: 'Lleida. Fotos, cocina y montaña.',
      link: 'https://lumen.app/martasoler',
    });
  });

  test('la insignia de verificado se puede ocultar', async () => {
    await update(LAIA, { showVerified: false });
    expect((await social().profiles.byUsername(MARTA, 'laiagiro')).verified).toBe(false);
    await update(LAIA, { showVerified: true });
    expect((await social().profiles.byUsername(MARTA, 'laiagiro')).verified).toBe(true);
  });

  test('un perfil bloqueado o congelado no existe', async () => {
    env.identity.block(LAIA, MARTA);
    await expect(social().profiles.byUsername(MARTA, 'laiagiro')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    env.identity.frozen.add(JORDI);
    await expect(social().profiles.byUsername(MARTA, 'jordimas')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('Seguir y privacidad (SOC-02)', () => {
  test('seguir una cuenta pública es inmediato y suma en los recuentos', async () => {
    expect(await social().follows.follow(MARTA, LAIA)).toBe('following');
    await social().follows.follow(LAIA, MARTA);
    const laia = await social().profiles.byUsername(MARTA, 'laiagiro');
    expect(laia.counts).toMatchObject({ followers: 1, following: 1 });
    expect(laia.relation).toEqual({ following: 'following', followsYou: true });
    await social().follows.unfollow(MARTA, LAIA);
    expect((await social().profiles.byUsername(MARTA, 'laiagiro')).counts.followers).toBe(0);
  });

  test('una cuenta privada recibe solicitudes y oculta sus listas hasta aceptar', async () => {
    await update(LAIA, { private: true });
    expect(await social().follows.follow(MARTA, LAIA)).toBe('requested');
    const locked = await social().profiles.byUsername(MARTA, 'laiagiro');
    expect(locked).toMatchObject({ locked: true, relation: { following: 'requested' } });
    await expect(social().follows.list(MARTA, LAIA, 'followers')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });

    const requests = await social().follows.requests(LAIA);
    expect(requests.people.map((p) => p.username)).toEqual(['martasoler']);
    await social().follows.accept(LAIA, MARTA);
    expect((await social().profiles.byUsername(MARTA, 'laiagiro')).locked).toBe(false);
    expect((await social().follows.list(MARTA, LAIA, 'followers')).people).toHaveLength(1);
  });

  test('rechazar una solicitud o pasar a pública', async () => {
    await update(LAIA, { private: true });
    await social().follows.follow(MARTA, LAIA);
    await social().follows.follow(JORDI, LAIA);
    await social().follows.decline(LAIA, MARTA);
    expect(await social().follows.state(MARTA, LAIA)).toBe('none');
    await update(LAIA, { private: false });
    expect(await social().follows.state(JORDI, LAIA)).toBe('following');
  });

  test('nadie se sigue a sí mismo y se puede eliminar a un seguidor', async () => {
    await expect(social().follows.follow(MARTA, MARTA)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await social().follows.follow(JORDI, MARTA);
    await social().follows.removeFollower(MARTA, JORDI);
    expect(await social().follows.state(JORDI, MARTA)).toBe('none');
  });

  test('«Lo siguen Laia Giró y 1 persona más» con la relación de quien mira', async () => {
    await social().follows.follow(MARTA, LAIA);
    await social().follows.follow(MARTA, AINA);
    await social().follows.follow(LAIA, JORDI);
    await social().follows.follow(AINA, JORDI);
    const jordi = await social().profiles.byUsername(MARTA, 'jordimas');
    expect(jordi.mutuals.others + jordi.mutuals.names.length).toBe(2);
    expect(jordi.mutuals.names).toContain('Laia Giró');
    const followers = await social().follows.list(MARTA, JORDI, 'followers');
    expect(followers.people.map((p) => [p.username, p.following])).toEqual(
      expect.arrayContaining([
        ['laiagiro', 'following'],
        ['ainapons', 'following'],
      ]),
    );
  });

  test('las listas largas van por páginas', async () => {
    for (let i = 0; i < 55; i++) {
      const id = `01900000-0000-7000-8000-1${String(i).padStart(11, '0')}`;
      env.identity.add(id, `persona${i}`);
      env.clock.offsetMs = i;
      await social().follows.follow(id, MARTA);
    }
    const first = await social().follows.list(MARTA, MARTA, 'followers');
    expect(first.people).toHaveLength(50);
    expect(first.people[0]!.username).toBe('persona54');
    const second = await social().follows.list(MARTA, MARTA, 'followers', first.next!);
    expect(second.people.map((p) => p.username)).toEqual([
      'persona4',
      'persona3',
      'persona2',
      'persona1',
      'persona0',
    ]);
    expect(second.next).toBeNull();
    await expect(social().follows.list(MARTA, MARTA, 'followers', 'x')).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });

  test('bloquear rompe la relación en los dos sentidos', async () => {
    await social().follows.follow(MARTA, LAIA);
    await social().follows.follow(LAIA, MARTA);
    await social().bestFriends.set(MARTA, [LAIA]);
    await social().onBlocked(LAIA, MARTA);
    expect(await social().follows.state(MARTA, LAIA)).toBe('none');
    expect(await social().follows.state(LAIA, MARTA)).toBe('none');
    expect(await social().bestFriends.ids(MARTA)).toEqual([]);
  });
});

describe('Mejores amigos (SOC-03)', () => {
  test('la lista es privada, sugiere a quien sigues y no admite bloqueos', async () => {
    await social().follows.follow(MARTA, LAIA);
    await social().follows.follow(MARTA, JORDI);
    const initial = await social().bestFriends.get(MARTA);
    expect(initial.friends).toEqual([]);
    expect(initial.suggestions.map((p) => p.username).sort()).toEqual(['jordimas', 'laiagiro']);

    const saved = await social().bestFriends.set(MARTA, [LAIA, AINA]);
    expect(saved.friends.map((p) => p.username)).toEqual(['laiagiro', 'ainapons']);
    expect(saved.suggestions.map((p) => p.username)).toEqual(['jordimas']);

    env.identity.block(JORDI, MARTA);
    await expect(social().bestFriends.set(MARTA, [JORDI])).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(social().bestFriends.set(MARTA, [MARTA])).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });

  test('borrar la cuenta borra perfil, relaciones y listas', async () => {
    await update(LAIA);
    await social().follows.follow(MARTA, LAIA);
    await social().bestFriends.set(MARTA, [LAIA]);
    await social().purgeAccount(LAIA);
    expect(await social().follows.state(MARTA, LAIA)).toBe('none');
    expect(await social().bestFriends.ids(MARTA)).toEqual([]);
  });
});
