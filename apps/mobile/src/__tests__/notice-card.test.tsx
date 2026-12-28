import type { Notice, NoticeKind } from '@lumen/contracts';
import { ThemeProvider } from '@lumen/ui';
import { AppState, Text, type AppStateStatus } from 'react-native';
import { centerApi } from '@/center/api';
import { Notices } from '@/center/Notices';
import { useFreshNotices, useFreshResource } from '@/center/fresh';
import { useSession } from '@/state/session';
import { useMessaging } from '@/messaging/state';
import { NoticeBanner } from '@/shell/NoticeBanner';
import { useNotificationPrefs } from '@/state/notificationPrefs';
import { usePreferences } from '@/state/preferences';
import { useSystemAccessibility } from '@/state/systemAccessibility';
import '@/shell/i18n';
import { act, renderRouter, screen } from '@/testing/render';
import { signedIn } from '@/testing/router';

const notices = jest.spyOn(centerApi, 'notices');
const player = jest.spyOn(jest.requireMock('expo-audio'), 'createAudioPlayer');
const bell = jest.fn(async () => ({}));
const notice = (kind: NoticeKind, minute: number): Notice => ({
  id: `${kind}:${minute}`,
  topic: kind.split('.')[0] as Notice['topic'],
  kind,
  actors: [],
  others: 0,
  ref: null,
  detail: null,
  at: `2026-12-23T10:${String(minute).padStart(2, '0')}:00.000Z`,
});
const reply = (...list: Notice[]) =>
  notices.mockResolvedValueOnce({ notices: list, unread: list.length, newest: null });
const pass = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
/** Volver a primer plano mira los avisos sin esperar al sondeo. */
const look = (state: AppStateStatus = 'active') =>
  act(async () =>
    jest
      .mocked(AppState.addEventListener)
      .mock.calls.forEach(([event, run]) => event === 'change' && run(state)),
  );
const card = () => screen.queryByText(/^Tienes \d+ avisos? nuevos?$/);

function Bell() {
  useFreshResource(bell);
  return <Text>campana</Text>;
}
const Page = () => (
  <ThemeProvider>
    <Bell />
    <NoticeBanner />
  </ThemeProvider>
);
async function open(initialUrl = '/inicio') {
  await renderRouter({ inicio: Page, notificaciones: Page }, { initialUrl });
  jest.useFakeTimers();
}

beforeEach(() => {
  jest.clearAllMocks();
  notices.mockReset().mockResolvedValue({ notices: [], unread: 0, newest: null });
  AppState.currentState = 'active';
  jest.spyOn(AppState, 'addEventListener');
  usePreferences.setState({ sounds: true });
  useNotificationPrefs.setState({ prefs: null });
  useMessaging.setState({ calls: null });
  useSystemAccessibility.setState({ screenReader: false });
});
afterEach(() => jest.useRealTimers());

test('lo que ya había al abrir no se anuncia; lo que llega sale, suena y se va a los 5 s', async () => {
  reply(notice('tienda.shipped', 1));
  await open();
  expect(card()).toBeNull();
  reply(notice('tienda.order', 2), notice('tienda.shipped', 1));
  await look();
  expect(card()).toHaveTextContent('Tienes 1 aviso nuevo');
  expect(player).toHaveBeenCalledTimes(1);
  await pass(4_000);
  expect(card()).toBeTruthy();
  await pass(2_000);
  expect(card()).toBeNull();
});

test('al llegar un aviso, lo que hay a la vista (la campana) se pone al día', async () => {
  await open();
  const before = bell.mock.calls.length;
  reply(notice('tienda.order', 2));
  await look();
  expect(bell).toHaveBeenCalledTimes(before + 1);
});

test('tras un rato fuera el aviso sale, pero la campana no se pide otra vez: ya se recarga sola', async () => {
  await open();
  const before = bell.mock.calls.length;
  await look('background');
  await pass(61_000);
  reply(notice('tienda.order', 2));
  await look();
  expect(card()).toBeTruthy();
  expect(bell).toHaveBeenCalledTimes(before);
});

test('con los sonidos apagados o en una llamada se ve, pero no suena', async () => {
  usePreferences.setState({ sounds: false });
  await open();
  reply(notice('tienda.order', 2));
  await look();
  expect(card()).toBeTruthy();
  await act(async () => {
    usePreferences.setState({ sounds: true });
    useMessaging.setState({ calls: { call: {} } as never });
  });
  reply(notice('tienda.order', 3));
  await look();
  expect(card()).toBeTruthy();
  expect(player).not.toHaveBeenCalled();
});

test('en el propio centro de avisos no sale la tarjeta', async () => {
  await open('/notificaciones');
  reply(notice('tienda.order', 2));
  await look();
  expect(card()).toBeNull();
  expect(player).not.toHaveBeenCalled();
});

test('con lector de pantalla no se va sola: se cierra con su botón', async () => {
  useSystemAccessibility.setState({ screenReader: true });
  await open();
  reply(notice('tienda.order', 2));
  await look();
  await pass(30_000);
  expect(card()).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Cerrar' })).toBeTruthy();
});

test('de noche con «No molestar», un aviso de seguridad pasa y los demás no cuentan', async () => {
  const night = jest.spyOn(Date.prototype, 'getHours').mockReturnValue(2);
  useNotificationPrefs.setState({ prefs: { quietHours: true } as never });
  await open();
  reply(notice('seguridad.session', 3), notice('tienda.order', 2));
  await look();
  expect(card()).toHaveTextContent('Tienes 1 aviso nuevo');
  night.mockRestore();
});

test('en segundo plano no se pregunta nada al servidor', async () => {
  jest.useFakeTimers();
  await renderRouter({ inicio: Page }, { initialUrl: '/inicio' });
  notices.mockClear();
  AppState.currentState = 'background';
  await look();
  expect(notices).not.toHaveBeenCalled();
});

test('un segundo aviso con la tarjeta puesta la deja otros 5 s', async () => {
  await open();
  reply(notice('tienda.order', 2));
  await look();
  await pass(4_000);
  reply(notice('tienda.return', 3), notice('tienda.order', 2));
  await look();
  await pass(3_000);
  expect(card()).toBeTruthy();
  await pass(3_000);
  expect(card()).toBeNull();
});

test('un pilar que falla y vuelve ni repite sus avisos ni apaga la campana (ROB-07, R6-04)', async () => {
  const shop = notice('tienda.order', 5);
  const social = notice('social.like', 2);
  reply(shop, social);
  await open();
  notices.mockResolvedValueOnce({
    notices: [social],
    unread: 1,
    newest: null,
    failed: ['tienda'],
  });
  await look();
  expect(useFreshNotices.getState().unread).toBe(2);
  reply(shop, social);
  await look();
  expect(card()).toBeNull();
});

test('ver el centro apaga la marca de sin ver; y al salir, la siguiente cuenta empieza sin ella', async () => {
  signedIn();
  const markSeen = jest.spyOn(centerApi, 'markSeen').mockResolvedValue(undefined);
  const like = notice('social.like', 2);
  notices.mockResolvedValue({ notices: [like], unread: 1, newest: like.at });
  useFreshNotices.setState({ unread: 1 });
  await renderRouter(
    {
      inicio: () => (
        <ThemeProvider>
          <Notices />
        </ThemeProvider>
      ),
    },
    { initialUrl: '/inicio' },
  );
  expect(markSeen).toHaveBeenCalledWith(like.at);
  expect(useFreshNotices.getState().unread).toBe(0);
  useFreshNotices.setState({ unread: 3 });
  await act(() => useSession.getState().signOut());
  expect(useFreshNotices.getState().unread).toBe(0);
});
