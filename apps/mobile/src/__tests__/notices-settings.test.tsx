import { NOTIFICATION_DEFAULTS, type Notice, type NoticeKind } from '@lumen/contracts';
import { createI18n } from '@lumen/i18n';
import * as Notifications from 'expo-notifications';
import { noticesArrived } from '@/center/fresh';
import { noticeTarget, noticeText } from '@/center/text';
import { useNotificationPrefs } from '@/state/notificationPrefs';
import { usePreferences } from '@/state/preferences';
import { compileWith } from '@/testing/pillars';
import { act, fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { mockServer, routes, serverFailure, signedIn } from '@/testing/router';

const PREFS = '/v1/notification-preferences';
const REF = '01900000-0000-7000-8000-0000000000aa';
const person = (displayName: string) => ({
  accountId: '01900000-0000-7000-8000-000000000008',
  username: displayName.toLowerCase(),
  displayName,
  verified: true,
});
const make = (kind: NoticeKind, change: Partial<Notice> = {}): Notice => ({
  id: kind,
  kind,
  topic: kind.split('.')[0] as Notice['topic'],
  actors: [],
  others: 0,
  ref: REF,
  detail: null,
  at: new Date().toISOString(),
  ...change,
});
beforeEach(() => {
  signedIn();
  useNotificationPrefs.setState({ prefs: null });
});

describe('centro de avisos', () => {
  test('si el pilar filtrado se queda sin avisos, vuelven todos', async () => {
    const like = make('social.like', { actors: [person('Laia')] });
    const order = make('tienda.order');
    const session = make('seguridad.session', { detail: 'MacBook Air' });
    mockServer({
      '/v1/notices': [{ notices: [like, order], unread: 0 }],
    });
    await renderRouter(routes(), { initialUrl: '/notificaciones' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Tienda' }));
    expect(screen.queryByText(/Laia/)).toBeNull();
    mockServer({ '/v1/notices': [{ notices: [like, session], unread: 0 }] });
    await act(async () => noticesArrived());
    expect(await screen.findByText(/Laia/)).toBeTruthy();
  });

  test('«y 2 más» cuenta también a quien viene con nombre', () => {
    const { t } = createI18n('es');
    const like = make('social.like', { actors: [person('Laia'), person('Carla')], others: 1 });
    const { title } = noticeText(like, t, { euros: String, date: String });
    expect(title).toBe('A Laia y 2 más les gusta tu publicación');
  });

  test('los de seguridad de Banco abren su pantalla con el aviso, y una portada, con flecha', () => {
    expect(noticeTarget(make('banco.newPayee'))).toEqual({
      pathname: '/banco/movimiento/[id]',
      params: { id: REF, aviso: 'seguridad' },
    });
    expect(noticeTarget(make('tienda.returnComing'))).toEqual({
      pathname: '/tienda/ventas',
      params: { venta: REF },
    });
    expect(noticeTarget(make('tienda.dispatch', { ref: null }))).toEqual({
      pathname: '/tienda/vender',
      params: { volver: '1' },
    });
  });
});

describe('ajustes de notificaciones', () => {
  const open = () => renderRouter(routes(), { initialUrl: '/ajustes/notificaciones' });
  const toggle = (name: string) => screen.findByRole('switch', { name });
  const COME_BACK = 'Recordatorios para volver';

  test('apagar un pilar no toca los demás', async () => {
    compileWith();
    const replies = [NOTIFICATION_DEFAULTS, NOTIFICATION_DEFAULTS];
    const calls = mockServer({ [PREFS]: replies });
    await open();
    await toggle('Comida');
    replies.length = 0;
    await fireEvent.press(await toggle('Comida'));
    const topics = {
      ...NOTIFICATION_DEFAULTS.topics,
      comida: !NOTIFICATION_DEFAULTS.topics.comida,
    };
    await waitFor(() =>
      expect(calls.at(-1)).toEqual({ path: PREFS, body: { ...NOTIFICATION_DEFAULTS, topics } }),
    );
  });

  test('si el cambio no se guarda, se dice y el interruptor vuelve a su sitio', async () => {
    compileWith();
    const replies: unknown[] = [NOTIFICATION_DEFAULTS, NOTIFICATION_DEFAULTS];
    mockServer({ [PREFS]: replies });
    await open();
    await toggle('Comida');
    // Tras el fallo se vuelve a leer: dice que no se guardó.
    replies.splice(0, replies.length, serverFailure(500, 'INTERNAL'), NOTIFICATION_DEFAULTS);
    await fireEvent.press(await toggle('Comida'));
    expect(await screen.findByText('No se ha podido guardar')).toBeTruthy();
    expect((await toggle('Comida')).props.accessibilityState.checked).toBe(
      NOTIFICATION_DEFAULTS.topics.comida,
    );
  });

  test('sin permiso del teléfono los recordatorios salen apagados, y encenderlos lo pide', async () => {
    const permission = jest.mocked(Notifications.getPermissionsAsync);
    permission.mockResolvedValue({ granted: false, canAskAgain: true } as never);
    const ask = jest.mocked(Notifications.requestPermissionsAsync).mockClear();
    usePreferences.setState({ comeBack: true });
    mockServer({});
    await open();
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: COME_BACK, checked: false })).toBeTruthy(),
    );
    permission.mockResolvedValue({ granted: true } as never);
    await fireEvent.press(await toggle(COME_BACK));
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('switch', { name: COME_BACK, checked: true })).toBeTruthy();
  });
});
