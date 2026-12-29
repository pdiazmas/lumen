import { LumenError, type OpenedMedia } from '@lumen/contracts';
import { Readable } from 'node:stream';
import type { ReportedTarget } from '../intake';
import { closeTestModeration, createTestModeration, FakeEnforcer } from '../testing';

const POST = '01900000-0000-7000-8000-000000000001';
const ADRIAN = '01900000-0000-7000-8000-0000000000a1';
const [CLEAN, NUDE, GONE, BROKEN] = [1, 2, 3, 4].map(
  (n) => `01900000-0000-7000-8000-0000000000f${n}`,
) as [string, string, string, string];
const target: ReportedTarget = {
  ...{ origin: 'social', target: 'publicacion' },
  ...{ targetId: POST, accountId: ADRIAN },
};

/** Publicación con fotos; cada una se abre con su propio id como contenido. */
class Gallery extends FakeEnforcer {
  photos: string[] = [];
  override async evidence(...args: Parameters<FakeEnforcer['evidence']>) {
    return { ...(await super.evidence(...args)), mediaIds: this.photos };
  }
  async openEvidence(id: string): Promise<OpenedMedia> {
    if (id === GONE) throw new LumenError('NOT_FOUND');
    return { stream: Readable.from([id]), contentType: 'image/jpeg', size: 1, range: null };
  }
}

async function setup(photos: string[]) {
  const seen: string[] = [];
  const gallery = Object.assign(new Gallery(), { photos });
  const mediaClassifier = {
    broken: true,
    async classifyMedia({ stream }: OpenedMedia) {
      const [id] = (await stream.toArray()) as string[];
      seen.push(id!);
      if (id === BROKEN && this.broken) throw new Error('sin memoria');
      return { reasons: ['sexual' as const], score: id === NUDE ? 0.95 : 0.4 };
    },
  };
  const env = await createTestModeration({ enforcers: { social: gallery }, mediaClassifier });
  const open = async () => (await env.moderation.cases.queue()).cases;
  return { ...env, gallery, seen, mediaClassifier, open };
}

afterEach(closeTestModeration);

describe('revisión automática de fotos y vídeos (TRV-07)', () => {
  it('abre un solo caso con lo dudoso, sin retirar nada, y no mira dos veces lo mismo', async () => {
    const { moderation, gallery, seen, open } = await setup([CLEAN, NUDE, GONE]);
    await moderation.media.watch(target);
    await moderation.media.watch(target);
    await Promise.all([moderation.media.run(), moderation.media.run()]);
    expect(seen.sort()).toEqual([CLEAN, NUDE]);
    expect(await open()).toMatchObject([
      { accountId: ADRIAN, reason: 'sexual', detection: 'automatica' },
    ]);
    expect(gallery.removed.size).toBe(0);
    await moderation.media.watch(target);
    await moderation.media.run();
    expect(seen).toHaveLength(2);
  });

  it('la que falla no frena a las demás y se repite, pero no para siempre', async () => {
    const { moderation, seen, mediaClassifier, open } = await setup([BROKEN, NUDE]);
    await moderation.media.watch(target);
    await expect(moderation.media.run()).rejects.toThrow('1 imágenes sin revisar');
    expect(await open()).toHaveLength(1);
    mediaClassifier.broken = false;
    await moderation.media.run();
    expect(seen.filter((id) => id === BROKEN)).toHaveLength(2);

    const stuck = await setup([BROKEN]);
    await stuck.moderation.media.watch(target);
    for (let i = 0; i < 12; i++) await stuck.moderation.media.run().catch(() => undefined);
    expect(stuck.seen).toHaveLength(10);
  });

  it('se olvida al borrar la cuenta y al cabo de un año', async () => {
    const { moderation, seen, clock } = await setup([CLEAN]);
    const again = async () => {
      await moderation.media.watch(target);
      await moderation.media.run();
      return seen.length;
    };
    expect(await again()).toBe(1);
    await moderation.retention.purgeAccount(ADRIAN);
    expect(await again()).toBe(2);
    clock.offsetMs = 366 * 86_400_000;
    await moderation.retention.purgeExpired();
    expect(await again()).toBe(3);
  });
});
