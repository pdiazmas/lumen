import { NOTIFICATION_DEFAULTS } from '@lumen/contracts';
import { i18n } from '@/shell/i18n';
import { useNotificationPrefs } from '@/state/notificationPrefs';
import { finishOnboarding, resumeAt } from '@/state/onboarding';
import { restorePreferences, usePreferences } from '@/state/preferences';
import { authedRequest, useSession } from '@/state/session';
import { accountStorage, tokenStorage } from '@/state/tokenStorage';
import {
  mockServer,
  noAnswer,
  serverFailure,
  signedIn,
  TEST_ACCOUNT,
  TEST_TOKENS,
} from '@/testing/router';

const session = () => useSession.getState();
beforeEach(signedIn);

describe('la sesión', () => {
  test('sin conexión la app abre con tu cuenta guardada (ROB-23b)', async () => {
    await session().signIn(TEST_TOKENS, TEST_ACCOUNT);
    useSession.setState({ status: 'loading', account: null, tokens: null, accountFresh: false });
    await session().restore();
    expect(session()).toMatchObject({
      status: 'signedIn',
      account: { username: 'martasoler' },
      accountFresh: false,
    });
  });

  test('al salir no queda en el móvil ni la sesión ni la cuenta, ni las preferencias de avisos', async () => {
    await session().signIn(TEST_TOKENS, TEST_ACCOUNT);
    useNotificationPrefs.setState({ prefs: NOTIFICATION_DEFAULTS });
    await session().signOut();
    expect(await tokenStorage.load()).toBeNull();
    expect(await accountStorage.load()).toBeNull();
    expect(useNotificationPrefs.getState().prefs).toBeNull();
    // La próxima cuenta se vuelve a pedir al servidor.
    expect(session()).toMatchObject({ accountFresh: false, expelled: false });
  });

  test('si la cierra el servidor, la bienvenida lo sabe para decirlo', async () => {
    const no = serverFailure(401, 'UNAUTHENTICATED');
    mockServer({ '/v1/account': [no], '/v1/auth/refresh': [no] });
    await expect(authedRequest('/v1/account')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(session()).toMatchObject({ status: 'signedOut', expelled: true });
  });

  test('un 403 que no ha escrito LUMEN no cierra la sesión (R6-06)', async () => {
    mockServer({
      '/v1/account': [serverFailure(401, 'UNAUTHENTICATED')],
      '/v1/auth/refresh': [serverFailure(403, 'INTERNAL')],
    });
    await expect(authedRequest('/v1/account')).rejects.toMatchObject({ status: 403 });
    expect(session().status).toBe('signedIn');
  });

  test('una renovación cuya respuesta se pierde se repite enseguida (ROB-20)', async () => {
    const calls = mockServer({
      '/v1/account': [serverFailure(401, 'UNAUTHENTICATED')],
      '/v1/auth/refresh': [noAnswer(), { ...TEST_TOKENS, accessToken: 'acceso-nuevo-0123456789' }], // gitleaks:allow
    });
    await authedRequest('/v1/account');
    expect(calls.filter(({ path }) => path === '/v1/auth/refresh')).toHaveLength(2);
    expect(session().tokens?.accessToken).toBe('acceso-nuevo-0123456789'); // gitleaks:allow
  });
});

test('un valor guardado que esta versión no conoce no cuenta; los demás, sí (R6-07)', async () => {
  const before = usePreferences.getState();
  const store = require('expo-secure-store');
  await store.setItemAsync(
    'lumen.preferences',
    JSON.stringify({
      theme: 'sepia',
      language: 'fr',
      sounds: false,
      accessibility: { boldText: 1 },
    }),
  );
  await restorePreferences();
  expect(usePreferences.getState()).toMatchObject({
    theme: before.theme,
    language: before.language,
    sounds: false,
    accessibility: before.accessibility,
  });
  usePreferences.setState(before, true);
  await store.setItemAsync('lumen.onboarding', JSON.stringify({ step: '/paso-viejo' }));
  expect(await resumeAt()).toBe('/inicio');
  await finishOnboarding();
});

test('el idioma, el tema y el saldo oculto siguen ahí al volver a abrir la app', async () => {
  const before = usePreferences.getState();
  await restorePreferences();
  before.setTheme('light');
  before.setLanguage('ca');
  before.setHideBalance(true);
  before.setAccessibility('boldText', true);
  await new Promise((done) => setTimeout(done, 0));
  // Otra apertura: todo por defecto hasta que se lee lo guardado.
  const saved = await require('expo-secure-store').getItemAsync('lumen.preferences');
  usePreferences.setState(before, true);
  await i18n.changeLanguage('es');
  await new Promise((done) => setTimeout(done, 0));
  await require('expo-secure-store').setItemAsync('lumen.preferences', saved);
  await restorePreferences();
  expect(usePreferences.getState()).toMatchObject({
    theme: 'light',
    language: 'ca',
    hideBalance: true,
    accessibility: { boldText: true, captions: true },
  });
  expect(i18n.language).toBe('ca');
  usePreferences.setState(before, true);
  await i18n.changeLanguage('es');
});
