import type { Notice } from '@lumen/contracts';
import { AppState } from 'react-native';
import { act, fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { freshNotices, newestOf } from '@/center/useNewNotices';
import { inQuietHours, useNotificationPrefs } from '@/state/notificationPrefs';
import { mockServer, routes, signedIn } from '@/testing/router';

const at = (minute: number) => `2026-12-23T10:${String(minute).padStart(2, '0')}:00.000Z`;
const dated = (...minutes: number[]) => minutes.map((minute) => ({ at: at(minute) }));

describe('qué avisos son nuevos', () => {
  test('los posteriores a lo último que se había visto llegar', () => {
    expect(freshNotices(dated(5, 4, 1), 3, at(1))).toHaveLength(2);
    expect(freshNotices(dated(5, 4, 1), 3, at(5))).toHaveLength(0);
  });

  test('un pilar que falla y vuelve no trae nada nuevo, aunque suba la cuenta (ROB-07)', () => {
    const since = newestOf(dated(5), at(1));
    expect(freshNotices(dated(5, 4, 3, 2), 4, since)).toHaveLength(0);
    // El punto de partida no baja aunque falte lo más reciente.
    expect(newestOf(dated(2), since)).toBe(at(5));
  });

  test('ya vistos en otro sitio, no se anuncian', () => {
    expect(freshNotices(dated(5), 0, at(1))).toHaveLength(0);
  });
});

test.each([
  [22, false],
  [23, true],
  [3, true],
  [7, true],
  [8, false],
])('«No molestar» a las %i h: %s', (hour, quiet) => {
  expect(inQuietHours(new Date(2026, 11, 23, hour, 30))).toBe(quiet);
});

describe('la tarjeta', () => {
  const notice = (kind: Notice['kind'], minute: number): Notice => ({
    id: `${kind}:${minute}`,
    topic: kind.split('.')[0] as Notice['topic'],
    kind,
    actors: [],
    others: 0,
    ref: null,
    detail: null,
    at: at(minute),
  });
  const first = { notices: [notice('tienda.shipped', 1)], unread: 1 };
  /** Volver a primer plano mira los avisos sin esperar al siguiente sondeo. */
  const comeBack = () => {
    const calls = jest.mocked(AppState.addEventListener).mock.calls;
    return act(async () => calls.forEach(([event, run]) => event === 'change' && run('active')));
  };

  beforeEach(() => {
    signedIn();
    AppState.currentState = 'active';
    jest.spyOn(AppState, 'addEventListener').mockClear();
    useNotificationPrefs.setState({ prefs: null });
  });

  async function open(second: Notice[]) {
    mockServer({
      '/v1/home': [{ items: [], unread: 1 }],
      '/v1/notices': [first, { notices: second, unread: second.length }],
    });
    await renderRouter(routes(), { initialUrl: '/ajustes/idioma' });
    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/v1/notices'),
        expect.anything(),
      ),
    );
    await comeBack();
  }

  test('baja con lo que ha llegado y lleva al centro', async () => {
    await open([notice('tienda.order', 9), ...first.notices]);
    await fireEvent.press(await screen.findByRole('button', { name: 'Tienes 1 aviso nuevo' }));
    expect(screen).toHavePathname('/notificaciones');
  });

  test('de noche con «No molestar» solo pasan los de seguridad (DAT-10)', async () => {
    const prefs = { quietHours: true, lockScreenContent: false, topics: {} } as never;
    jest.spyOn(Date.prototype, 'getHours').mockReturnValue(2);
    useNotificationPrefs.setState({ prefs, fresh: true });
    await open([notice('tienda.order', 9), ...first.notices]);
    expect(screen.queryByText('Tienes 1 aviso nuevo')).toBeNull();
    jest.restoreAllMocks();
  });
});
