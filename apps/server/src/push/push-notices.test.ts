import { NOTIFICATION_DEFAULTS, type Notice, type NotificationPrefs } from '@lumen/contracts';
import type { PushTarget } from '@lumen/identity';
import { Logger } from '@nestjs/common';
import type { PushSender } from './apns';
import { PushNotices } from './push-notices';

const NOON = '2026-12-29T11:00:00.000Z';
const NIGHT = '2026-12-29T23:30:00.000Z';
const notice = (topic: Notice['topic'], at: string) => ({ topic, at }) as Notice;

/** Un iPhone de Marta, con lo que hay en su centro de avisos. */
function setup(prefs: Partial<NotificationPrefs> = {}, kind: PushTarget['kind'] = 'apple') {
  let now = new Date(NOON);
  let notices: Notice[] = [];
  let seenAt: Date | null = null;
  let targets = [
    {
      sessionId: 's1',
      accountId: 'marta',
      kind,
      token: 'ab',
      webKeys: null,
      language: 'ca' as const,
      noticedAt: new Date('2026-12-29T10:00:00.000Z'),
    },
  ];
  const send = jest.fn<ReturnType<PushSender['send']>, Parameters<PushSender['send']>>(
    async () => 'sent',
  );
  const identity = {
    pushTokens: {
      targets: async (id?: string) => targets.filter((t) => !id || t.sessionId === id),
      noticed: async (id: string, at: Date) => {
        targets = targets.map((t) => (t.sessionId === id ? { ...t, noticedAt: at } : t));
      },
      forget: async (id: string) => {
        targets = targets.filter((t) => t.sessionId !== id);
      },
    },
    notificationPrefs: {
      get: async () => ({ ...NOTIFICATION_DEFAULTS, ...prefs }),
      seenAt: async () => seenAt,
    },
    directory: { isActive: async () => true },
  };
  const push = new PushNotices(
    identity as never,
    { send },
    async () => ({ notices, unread: 0 }),
    () => now,
  );
  return {
    push,
    send,
    count: () => targets.length,
    at: (iso: string) => (now = new Date(iso)),
    see: (iso: string) => (seenAt = new Date(iso)),
    add: (...more: Notice[]) => (notices = [...notices, ...more]),
  };
}

describe('avisos con la app cerrada (NUC-16, TRV-04)', () => {
  jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  afterAll(() => jest.restoreAllMocks());

  test('lo que espera un permiso avisa ya, solo a los móviles de esa cuenta (D-290)', async () => {
    const { push, send, add } = setup();
    add(notice('seguridad', '2026-12-29T10:59:00.000Z'));
    await push.tellAccount('laia');
    expect(send).not.toHaveBeenCalled();
    await push.tellAccount('marta');
    await push.sweep();
    expect(send).toHaveBeenCalledTimes(1);
  });

  test('avisa una vez de lo nuevo, sin decir qué es ni de quién', async () => {
    const { push, send, add } = setup();
    await push.sweep();
    expect(send).not.toHaveBeenCalled();
    add(notice('citas', '2026-12-29T10:30:00.000Z'), notice('social', '2026-12-29T10:40:00.000Z'));
    await push.sweep();
    await push.sweep();
    expect(send.mock.calls).toEqual([
      [
        expect.objectContaining({ token: 'ab' }),
        { title: 'LUMEN', body: 'Tens avisos nous', href: '/notificaciones', group: 'notices' },
      ],
    ]);
  });

  test('lo que ya ha visto en la app no suena', async () => {
    const { push, send, add, see } = setup();
    add(notice('social', '2026-12-29T10:30:00.000Z'));
    see('2026-12-29T10:45:00.000Z');
    await push.sweep();
    expect(send).not.toHaveBeenCalled();
  });

  test('de noche, si lo pidió, solo suena la seguridad; lo demás espera a la mañana', async () => {
    const { push, send, add, at } = setup({ quietHours: true });
    at(NIGHT);
    add(notice('social', '2026-12-29T23:00:00.000Z'));
    await push.sweep();
    await push.message('s1');
    expect(send).not.toHaveBeenCalled();
    add(notice('seguridad', '2026-12-29T23:10:00.000Z'));
    await push.sweep();
    expect(send).toHaveBeenCalledTimes(1);
  });

  test('una conversación seguida suena como mucho una vez por minuto', async () => {
    const { push, send, at } = setup();
    await push.message('s1');
    await push.message('s1');
    await push.message('otra-sesion');
    at('2026-12-29T11:01:00.000Z');
    await push.message('s1');
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0]![1]).toMatchObject({
      body: 'Tens missatges nous',
      href: '/mensajes',
    });
  });

  test('a un buzón le llega cada mensaje: no suena, y el móvil mira la hora del último (D-293)', async () => {
    const { push, send } = setup({}, 'mailbox');
    await push.message('s1');
    await push.message('s1');
    expect(send).toHaveBeenCalledTimes(2);
  });

  test('un móvil sin la app se olvida, y un fallo no rompe el envío del mensaje', async () => {
    const { push, send, at, count } = setup();
    send.mockRejectedValueOnce(new Error('Apple caído'));
    await expect(push.message('s1')).resolves.toBeUndefined();
    send.mockResolvedValueOnce('gone');
    at('2026-12-29T11:05:00.000Z');
    await push.message('s1');
    expect(count()).toBe(0);
  });
});
