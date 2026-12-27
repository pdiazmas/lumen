import {
  APP_CONTRACT_HEADER,
  NOTIFICATION_DEFAULTS,
  type CenterSource,
  type Notice,
} from '@lumen/contracts';
import { FlagService } from '@lumen/flags';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { IDENTITY } from '../identity/tokens';
import { CENTER_SOURCES, CenterController } from './center.controller';

const at = '2026-12-21T10:00:00.000Z';
const source = (kind: Notice['kind']): CenterSource => {
  const topic = kind.split('.')[0] as Notice['topic'];
  const notice = {
    id: kind,
    topic,
    kind,
    actors: [],
    others: 0,
    ref: null,
    detail: null,
    at,
  };
  return { topic, notices: async () => [notice] };
};
const broken: CenterSource = {
  topic: 'banco',
  notices: () => Promise.reject(new Error('secreto')),
};

describe('Inicio y avisos: lo que el servidor junta y a qué app se lo da', () => {
  let app: INestApplication;
  let topics = { ...NOTIFICATION_DEFAULTS.topics };
  const flags = { isPillarEnabled: jest.fn((..._asked: unknown[]) => true) };
  const markSeen = jest.fn(async () => undefined);
  beforeAll(async () => {
    const identity = {
      directory: { profiles: async () => [{ verified: true }] },
      notificationPrefs: {
        get: async () => ({ topics }),
        seenAt: async () => null,
        markSeen,
      },
    };
    const module = await Test.createTestingModule({
      controllers: [CenterController],
      providers: [
        { provide: IDENTITY, useValue: identity },
        { provide: FlagService, useValue: flags },
        {
          provide: CENTER_SOURCES,
          useValue: [
            { pillar: 'social', source: source('social.like') },
            { pillar: 'banco', source: broken },
          ],
        },
      ],
    }).compile();
    app = module.createNestApplication({ logger: false });
    app.use((req: Record<string, unknown>, _res: unknown, next: () => void) => {
      req.principal = { accountId: 'a', sessionId: 's' };
      next();
    });
    await app.init();
  });
  afterAll(() => app.close());
  const get = async (path: string, headers = {}) =>
    (await request(app.getHttpServer()).get(path).set(headers).expect(200)).body;

  test('la primera app no recibe `failed`, que rechazaría; la de ahora, sí', async () => {
    expect(await get('/v1/home')).not.toHaveProperty('failed');
    expect(await get('/v1/notices')).not.toHaveProperty('failed');
    expect(await get('/v1/home', { [APP_CONTRACT_HEADER]: '1' })).toMatchObject({
      failed: ['banco'],
    });
    expect(await get('/v1/notices?tolerant=1')).toMatchObject({
      failed: ['banco'],
    });
  });

  test('los avisos de un pilar que la persona ha apagado no salen', async () => {
    topics = { ...topics, social: false };
    expect((await get('/v1/notices')).notices).toEqual([]);
    topics = { ...topics, social: true };
    expect((await get('/v1/notices')).notices).toHaveLength(1);
  });

  test('un pilar que solo está en una ciudad se mira con la de quien pide', async () => {
    await get('/v1/notices', { 'x-lumen-city': 'lleida' });
    expect(flags.isPillarEnabled).toHaveBeenLastCalledWith(expect.anything(), {
      city: 'lleida',
    });
  });
});
