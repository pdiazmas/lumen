import type { PostCreate } from '@lumen/contracts';
import { jitter, NO_TASTE, scoreOf, spread, viewWeight, type Candidate } from '../recommendations';
import { PEOPLE, publishPost } from '../testing';
import { HOUR, socialHarness } from './harness';

const { marta: MARTA, laia: LAIA, jordi: JORDI, aina: AINA } = PEOPLE;
const { social, later } = socialHarness();

const publish = (author: string, change: Partial<PostCreate> = {}) =>
  publishPost(social(), author, change);
const forYou = async (viewer: string) =>
  (await social().feed.feed(viewer, 'para-ti')).posts.map((p) => p.id);
const watched = (postId: string) => ({ postId, dwellMs: 20_000, completed: true });
const skipped = (postId: string) => ({ postId, dwellMs: 300, completed: false });

const candidate = (change: Partial<Candidate> = {}): Candidate => ({
  id: 'p',
  authorId: 'a',
  ageHours: 1,
  likes: 0,
  comments: 0,
  saves: 0,
  tags: [],
  followed: false,
  followedTag: false,
  ...change,
});

describe('Puntuación (SOC-11)', () => {
  test('mirar suma, pasar de largo resta y a medias no dice nada', () => {
    expect(viewWeight({ dwellMs: 500, completed: false })).toBe(-1);
    expect(viewWeight({ dwellMs: 2000, completed: false })).toBe(0);
    expect(viewWeight({ dwellMs: 5000, completed: false })).toBe(1);
    expect(viewWeight({ dwellMs: 2000, completed: true })).toBe(2);
  });

  test('la afinidad sube, el rechazo baja y lo ya visto casi desaparece', () => {
    const base = scoreOf(candidate(), NO_TASTE, 0.5);
    const taste = (authors: [string, number][], seen: string[] = []) => ({
      authors: new Map(authors),
      tags: new Map([['arte', 6]]),
      seen: new Set(seen),
    });
    expect(scoreOf(candidate(), taste([['a', 8]]), 0.5)).toBeGreaterThan(base);
    expect(scoreOf(candidate(), taste([['a', -4]]), 0.5)).toBeLessThan(base);
    expect(scoreOf(candidate({ tags: ['arte'] }), taste([]), 0.5)).toBeGreaterThan(base);
    expect(scoreOf(candidate(), taste([], ['p']), 0.5)).toBeLessThan(base / 10);
    expect(scoreOf(candidate({ saves: 3 }), NO_TASTE, 0.5)).toBeGreaterThan(
      scoreOf(candidate({ likes: 3 }), NO_TASTE, 0.5),
    );
  });

  test('el azar es estable en el día y no deja seguidas dos de la misma cuenta', () => {
    expect(jitter('v', 'p', 1)).toBe(jitter('v', 'p', 1));
    expect(jitter('v', 'p', 1)).not.toBe(jitter('v', 'p', 2));
    const order = spread([
      { authorId: 'a' },
      { authorId: 'a' },
      { authorId: 'b' },
      { authorId: 'a' },
    ]);
    expect(order.map((o) => o.authorId)).toEqual(['a', 'b', 'a', 'a']);
  });
});

describe('Para ti por persona (SOC-11)', () => {
  test('lo que una persona mira hasta el final sube lo parecido solo para ella', async () => {
    const art = await publish(LAIA, { caption: 'Mural #arte' });
    const food = await publish(JORDI, { caption: 'Paella #comida' });
    await social().recommendations.record(MARTA, [watched(art.id), skipped(food.id)]);
    later(HOUR);
    const moreFood = await publish(JORDI, { caption: 'Fideuá #comida' });
    const moreArt = await publish(LAIA, { caption: 'Museo #arte' });

    const mine = await forYou(MARTA);
    expect(mine.indexOf(moreArt.id)).toBeLessThan(mine.indexOf(moreFood.id));
    // Lo ya visto queda al final, por detrás de lo nuevo.
    expect(mine.slice(0, 2).sort()).toEqual([moreArt.id, moreFood.id].sort());

    await social().recommendations.record(AINA, [watched(food.id), skipped(art.id)]);
    later(HOUR);
    const hers = await forYou(AINA);
    expect(hers.indexOf(moreFood.id)).toBeLessThan(hers.indexOf(moreArt.id));
  });

  test('me gusta, comentar y guardar también enseñan gustos', async () => {
    const art = await publish(LAIA, { caption: '#arte' });
    await social().interactions.like(MARTA, art.id);
    const taste = await social().recommendations.taste(MARTA);
    expect(taste.authors.get(LAIA)).toBe(3);
    expect(taste.tags.get('arte')).toBe(3);
  });

  test('no se apunta lo que no se puede ver, y se puede reiniciar', async () => {
    const post = await publish(LAIA, { caption: '#arte' });
    await social().recommendations.record(MARTA, [watched(post.id)]);
    await social().recommendations.record(MARTA, [watched(post.id)]);
    expect((await social().exportAccount(MARTA)).views).toMatchObject([
      { postId: post.id, views: 2, dwellMs: 40_000, completed: true },
    ]);
    await social().posts.setArchived(LAIA, post.id, true);
    await social().recommendations.record(AINA, [watched(post.id)]);
    expect((await social().exportAccount(AINA)).views).toEqual([]);

    await social().recommendations.purge(MARTA);
    expect((await social().recommendations.taste(MARTA)).authors.size).toBe(0);
  });

  test('lo mirado se borra a los 90 días', async () => {
    const post = await publish(LAIA);
    await social().recommendations.record(MARTA, [watched(post.id)]);
    later(91 * 24 * HOUR);
    await social().recommendations.purgeExpired();
    expect((await social().exportAccount(MARTA)).views).toEqual([]);
  });
});
