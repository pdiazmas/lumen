import {
  NOTIFICATION_DEFAULTS,
  type CenterSource,
  type HomeItem,
  type Notice,
  type NotificationTopic,
} from '@lumen/contracts';
import { createCenter, markSeen, type CenterOptions, type SeenStore } from './index';

const viewer = { accountId: '01900000-0000-7000-8000-000000000001', sessionId: 's1' };

const notice = (kind: Notice['kind'], at: string): Notice => ({
  id: `${kind}:${at}`,
  topic: kind.split('.')[0] as Notice['topic'],
  kind,
  actors: [],
  others: 0,
  ref: null,
  detail: null,
  at,
});

const item = (kind: HomeItem['kind'], at: string): HomeItem => ({
  topic: kind.split('.')[0] as HomeItem['topic'],
  kind,
  actors: [],
  count: 1,
  at,
});

function setup(
  sources: CenterSource[],
  topics = NOTIFICATION_DEFAULTS.topics,
  extra: Partial<CenterOptions> = {},
) {
  let seenAt: Date | null = null;
  const seen: SeenStore = {
    seenAt: async () => seenAt,
    markSeen: async (_id, at) => {
      seenAt = at;
    },
  };
  const now = { value: new Date('2026-12-21T12:00:00Z') };
  const center = createCenter({
    sources,
    seen,
    topics: async () => topics,
    ...extra,
  });
  const see = (until?: Date) => markSeen(seen, viewer.accountId, now.value, until);
  return { center, now, see };
}

const social: CenterSource = {
  topic: 'social',
  notices: async () => [notice('social.like', '2026-12-21T10:00:00.000Z')],
  homeItems: async () => [item('social.posts', '2026-12-21T09:00:00.000Z')],
};
const citas: CenterSource = {
  topic: 'citas',
  notices: async () => [notice('citas.match', '2026-12-21T11:00:00.000Z')],
  homeItems: async () => [item('citas.matches', '2026-12-21T11:00:00.000Z')],
};
const security: CenterSource = {
  topic: 'seguridad',
  notices: async () => [notice('seguridad.session', '2026-12-20T08:00:00.000Z')],
};

describe('centro de avisos (TRV-04)', () => {
  test('junta los avisos de todas las fuentes, del más reciente al más antiguo', async () => {
    const { center } = setup([social, security, citas]);
    const { notices, unread } = await center.notices(viewer);
    expect(notices.map((n) => n.kind)).toEqual(['citas.match', 'social.like', 'seguridad.session']);
    expect(unread).toBe(3);
  });

  test('al abrirlo quedan vistos, y solo cuenta lo que llega después', async () => {
    const { center, now, see } = setup([social, citas]);
    await see();
    expect((await center.notices(viewer)).unread).toBe(0);
    now.value = new Date('2026-12-21T08:00:00Z');
    await see();
    expect((await center.notices(viewer)).unread).toBe(2);
  });

  test('respeta los pilares apagados, que siguen en Inicio, y seguridad llega siempre', async () => {
    const topics: Record<NotificationTopic, boolean> = {
      ...NOTIFICATION_DEFAULTS.topics,
      social: false,
      citas: false,
    };
    const { center } = setup([social, citas, security], topics);
    expect((await center.notices(viewer)).notices.map((n) => n.kind)).toEqual([
      'seguridad.session',
    ]);
    const home = await center.home(viewer);
    expect(home.items.map((i) => i.kind)).toEqual(['citas.matches', 'social.posts']);
    expect(home.unread).toBe(1);
  });

  test('con la Tienda apagada solo llega que se ha retirado algo comprado (DSA art. 32)', async () => {
    const shop: CenterSource = {
      topic: 'tienda',
      notices: async () => [
        notice('tienda.shipped', '2026-12-21T12:00:00.000Z'),
        notice('tienda.recalled', '2026-12-21T11:00:00.000Z'),
      ],
    };
    const kinds = async (tienda: boolean) => {
      const { center } = setup([shop], { ...NOTIFICATION_DEFAULTS.topics, tienda });
      return (await center.notices(viewer)).notices.map((n) => n.kind);
    };
    expect(await kinds(true)).toEqual(['tienda.shipped', 'tienda.recalled']);
    expect(await kinds(false)).toEqual(['tienda.recalled']);
  });

  test('si una fuente falla, las demás se siguen enseñando', async () => {
    const broken: CenterSource = {
      topic: 'citas',
      notices: async () => Promise.reject(new Error('caído')),
    };
    const { center } = setup([broken, security]);
    expect((await center.notices(viewer)).notices).toHaveLength(1);
  });
});

describe('inicio unificado (TRV-02)', () => {
  test('lo destacado de cada pilar, lo más reciente primero, con los avisos sin ver', async () => {
    const { center } = setup([social, citas, security]);
    const home = await center.home(viewer);
    expect(home.items.map((i) => i.kind)).toEqual(['citas.matches', 'social.posts']);
    expect(home.unread).toBe(3);
  });

  test('una fuente que no contesta a tiempo no frena al resto y deja rastro (EST-61)', async () => {
    const failed: string[] = [];
    const slow: CenterSource = { topic: 'trabajo', notices: () => new Promise(() => undefined) };
    const { center } = setup([slow, security], undefined, {
      timeoutMs: 20,
      onFailure: (topic) => failed.push(topic),
    });
    const { notices } = await center.notices(viewer);
    expect(notices.map((n) => n.kind)).toEqual(['seguridad.session']);
    expect(failed).toEqual(['trabajo']);
    // Inicio también dice quién falta: su cuenta de avisos no es la de verdad.
    expect((await center.home(viewer)).failed).toEqual(['trabajo']);
  });

  test('Inicio lee las preferencias una sola vez (EST-61)', async () => {
    let reads = 0;
    const { center } = setup([social], undefined, {
      topics: async () => {
        reads += 1;
        return NOTIFICATION_DEFAULTS.topics;
      },
    });
    await center.home(viewer);
    expect(reads).toBe(1);
  });

  test('lo que llega entre leer y marcar sigue sin ver', async () => {
    const { center, see } = setup([social, citas]);
    await see(new Date('2026-12-21T10:00:00.000Z'));
    expect((await center.notices(viewer)).unread).toBe(1);
  });

  test('una fecha futura del móvil no da por visto lo que todavía no ha llegado', async () => {
    const { center, now, see } = setup([citas]);
    now.value = new Date('2026-12-21T10:30:00Z');
    await see(new Date('2030-01-01T00:00:00Z'));
    expect((await center.notices(viewer)).unread).toBe(1);
  });

  test('Inicio dice también quién no ha podido dar su tarjeta', async () => {
    const broken: CenterSource = {
      topic: 'banco',
      homeItems: () => Promise.reject(new Error('caído')),
    };
    const { center } = setup([broken, social]);
    expect(await center.home(viewer)).toMatchObject({ failed: ['banco'], unread: 1 });
  });

  test('dice qué tema no ha contestado y enseña el resto', async () => {
    const broken: CenterSource = {
      topic: 'banco',
      notices: () => Promise.reject(new Error('caído')),
    };
    const { center } = setup([broken, social]);
    expect(await center.notices(viewer)).toMatchObject({ failed: ['banco'], unread: 1 });
    expect(await setup([social]).center.notices(viewer)).not.toHaveProperty('failed');
  });

  test('cien avisos más nuevos no esconden los de seguridad', async () => {
    const noisy: CenterSource = {
      topic: 'social',
      notices: async () =>
        Array.from({ length: 105 }, (_, i) => ({
          ...notice('social.comment', '2026-12-21T11:30:00.000Z'),
          id: `social.comment:${i}`,
        })),
    };
    const { notices } = await setup([noisy, security]).center.notices(viewer);
    expect(notices).toHaveLength(100);
    expect(notices.at(-1)?.kind).toBe('seguridad.session');
  });

  test('los de la Tienda llegan siempre: son de un pedido propio y no se pueden apagar', async () => {
    const shop: CenterSource = {
      topic: 'tienda',
      notices: async () => [notice('tienda.shipped', '2026-12-21T10:00:00.000Z')],
    };
    const { notices } = await setup([shop]).center.notices(viewer);
    expect(notices.map((n) => n.kind)).toEqual(['tienda.shipped']);
  });

  test('lo que una app antigua no entiende ni se le manda ni cuenta como sin ver', async () => {
    const { notices, unread } = await setup([social, citas]).center.notices(viewer, (n) =>
      n.kind === 'citas.match' ? null : n,
    );
    expect(notices.map((n) => n.kind)).toEqual(['social.like']);
    expect(unread).toBe(1);
  });
});
