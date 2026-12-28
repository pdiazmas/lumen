import { exportMessages } from '@/features/privacy/exportMessages';
import type { StoredMessage } from '@/messaging/store';

const base = {
  peerId: 'p1',
  senderId: 'p1',
  mode: 'social',
  mine: false,
  sentAt: '2026-12-21T10:00:00.000Z',
  read: true,
  reactions: {},
} as const;

const messages: StoredMessage[] = [
  { ...base, id: 'm1', body: { kind: 'text', text: 'Hola' } },
  {
    ...base,
    id: 'm2',
    body: {
      kind: 'attachment',
      attachment: { id: 'a1', key: 'clave-secreta', type: 'voice', mime: 'audio/mp4', size: 10 },
    },
  },
];

describe('mensajes en la copia de datos (NUC-17)', () => {
  test('dicen con quién son y no llevan la clave de los archivos', async () => {
    const { messages: exported, people } = await exportMessages({
      allMessages: async () => messages,
      displayName: async () => 'Laia',
    });
    expect(exported.map((m) => m.with)).toEqual(['Laia', 'Laia']);
    expect(exported.map((m) => m.from)).toEqual(['Laia', 'Laia']);
    expect(people).toEqual({ p1: 'Laia' });
    expect(exported[0]?.body).toEqual({ kind: 'text', text: 'Hola' });
    expect(JSON.stringify(exported)).not.toContain('clave-secreta');
    expect(exported[1]?.body).toMatchObject({ attachment: { id: 'a1', type: 'voice' } });
  });

  test('si no se puede saber el nombre, queda el identificador', async () => {
    const {
      messages: [first],
    } = await exportMessages({
      allMessages: async () => messages,
      displayName: () => Promise.reject(new Error('sin red')),
    });
    expect(first?.with).toBe('p1');
  });
});
