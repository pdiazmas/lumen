import {
  NOTIFICATION_DEFAULTS,
  type CenterSource,
  type HomeItem,
  type Notice,
  type NotificationTopic,
} from '@lumen/contracts';
import { createCenter, type SeenStore } from './index';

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

function setup(sources: CenterSource[], topics = NOTIFICATION_DEFAULTS.topics) {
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
    clock: { now: () => now.value },
  });
  return { center, now };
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
    const { center, now } = setup([social, citas]);
    await center.markSeen(viewer.accountId);
    expect((await center.notices(viewer)).unread).toBe(0);
    now.value = new Date('2026-12-21T08:00:00Z');
    await center.markSeen(viewer.accountId);
    expect((await center.notices(viewer)).unread).toBe(2);
  });

  test('respeta los pilares apagados, pero los avisos de seguridad llegan siempre', async () => {
    const topics: Record<NotificationTopic, boolean> = {
      ...NOTIFICATION_DEFAULTS.topics,
      social: false,
      citas: false,
    };
    const { center } = setup([social, citas, security], topics);
    expect((await center.notices(viewer)).notices.map((n) => n.kind)).toEqual([
      'seguridad.session',
    ]);
    expect((await center.home(viewer)).items).toEqual([]);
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
});
