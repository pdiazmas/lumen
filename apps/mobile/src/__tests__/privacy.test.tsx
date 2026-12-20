import { CONSENT_PURPOSES, MODE_DEFAULTS, MODES } from '@lumen/contracts';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { mockServer, routes, signedIn } from '@/testing/router';

jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'es-ES' }] }));

const modes = { modes: MODES.map((mode) => ({ mode, ...MODE_DEFAULTS[mode] })) };
const consents = (granted = false) => ({
  consents: CONSENT_PURPOSES.map((purpose) => ({
    purpose,
    granted: granted && purpose === 'cross_contacts_dating',
    version: '2026-12',
    decidedAt: null,
  })),
});

describe('Modos y privacidad (NUC-09, NUC-10)', () => {
  beforeEach(signedIn);

  test('al empezar se eligen los modos y se guardan todos', async () => {
    const calls = mockServer({});
    await renderRouter(routes(), { initialUrl: '/modos' });
    await fireEvent.press(screen.getByRole('switch', { name: 'Citas' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Entrar en LUMEN' }));
    await waitFor(() => expect(screen).toHavePathname('/inicio'));
    expect(calls.map((c) => [c.path, c.body])).toEqual([
      ['/v1/modes/social', { enabled: true }],
      ['/v1/modes/dating', { enabled: true }],
      ['/v1/modes/work', { enabled: false }],
    ]);
  });

  test('en Citas el perfil solo lo ven personas verificadas y no se puede cambiar', async () => {
    mockServer({ '/v1/modes': [modes], '/v1/consents': [consents()] });
    await renderRouter(routes(), { initialUrl: '/ajustes/modos' });
    expect(await screen.findByText('Estás viendo los ajustes del modo Social.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Citas' }));
    expect(screen.getByText('Solo personas verificadas')).toBeTruthy();
    expect(screen.getByText('Perfil')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Perfil' })).toBeNull();
  });

  test('cambiar quién te escribe en Social abre las opciones y guarda la elegida', async () => {
    const calls = mockServer({ '/v1/modes': [modes, modes], '/v1/consents': [consents()] });
    await renderRouter(routes(), { initialUrl: '/ajustes/modos' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Quién puede escribirte' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Nadie' }));
    await waitFor(() =>
      expect(calls).toContainEqual({ path: '/v1/modes/social', body: { messages: 'nobody' } }),
    );
  });

  test('un cruce pide permiso explícito antes de activarse', async () => {
    const calls = mockServer({
      '/v1/modes': [modes],
      '/v1/consents': [consents(), consents(true), consents(true)],
    });
    await renderRouter(routes(), { initialUrl: '/ajustes/modos' });
    const cross = await screen.findByRole('switch', {
      name: 'Sugerir en Citas a amigos de amigos',
    });
    await fireEvent.press(cross);
    expect(screen.getByText('¿Usar tus contactos de Social en Citas?')).toBeTruthy();
    expect(calls.some((c) => c.body)).toBe(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Permitir' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        path: '/v1/consents',
        body: { decisions: [{ purpose: 'cross_contacts_dating', granted: true }] },
      }),
    );
  });
});
