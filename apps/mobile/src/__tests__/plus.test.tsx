import type { Invitations, PlusStatus } from '@lumen/contracts';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { usePendingInvite } from '@/features/plus/pendingInvite';
import { compileWith } from '@/testing/pillars';
import { mockServer, routes, signedIn, signedOut } from '@/testing/router';

const free: PlusStatus = {
  tier: 'gratis',
  trial: false,
  renewsAt: null,
  endsAt: null,
  trialAvailable: true,
};
const inAMonth = new Date(Date.now() + 30 * 86_400_000).toISOString();
const subscribed: PlusStatus = {
  ...free,
  tier: 'plus',
  trial: true,
  renewsAt: inAMonth,
  trialAvailable: false,
};

/** Los planes y las recompensas son de la edición completa, aunque el CI pruebe la pública. */
const complete = () => {
  compileWith();
  signedIn();
};

describe('sin planes a la venta (D-282)', () => {
  beforeEach(() => {
    compileWith('social,tienda');
    signedIn();
  });

  test('LUMEN Plus no sale en Ajustes', async () => {
    mockServer({});
    await renderRouter(routes(), { initialUrl: '/ajustes' });
    expect(await screen.findByText('Invita a tus amigos')).toBeTruthy();
    expect(screen.queryByText('LUMEN Plus')).toBeNull();
  });

  test('su pantalla lleva a Inicio', async () => {
    mockServer({});
    await renderRouter(routes(), { initialUrl: '/ajustes/plus' });
    await waitFor(() => expect(screen).toHavePathname('/inicio'));
  });

  test('invitar no promete dinero', async () => {
    mockServer({ '/v1/invitations': [{ code: 'martasoler', rewardCents: 500, invitations: [] }] });
    await renderRouter(routes(), { initialUrl: '/ajustes/invitar' });
    expect(await screen.findByText(/martasoler/)).toBeTruthy();
    expect(screen.queryByText(/€|recompensa/)).toBeNull();
  });
});

describe('LUMEN Plus (NUC-21)', () => {
  beforeEach(complete);

  test('prueba gratis con la hoja de pago y la compra confirmada en el servidor', async () => {
    const calls = mockServer({ '/v1/plus': [free, free, subscribed, subscribed, subscribed] });
    await renderRouter(routes(), { initialUrl: '/ajustes/plus' });
    expect(await screen.findByText('7,99 € al mes')).toBeTruthy();
    expect(screen.getByText('Primer mes gratis')).toBeTruthy();
    expect(screen.getByText(/Ver quién te ha dado like/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Probar Plus gratis' }));
    expect(screen.getByText('Compra simulada, sin cobro')).toBeTruthy();
    expect(screen.getByText(/Precio final con IVA incluido/)).toBeTruthy();
    expect(screen.getAllByText('0,00 €').length).toBeGreaterThan(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar compra' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/plus' && c.body)?.body).toEqual({
        tier: 'plus',
        purchase: { platform: 'ios', receipt: 'simulado:lumen.plus.mensual' },
      }),
    );
    expect(await screen.findByRole('button', { name: 'Cancelar suscripción' })).toBeTruthy();
  });

  test('cambiar de nivel con un plan en marcha no cobra nada hoy', async () => {
    mockServer({ '/v1/plus': [subscribed] });
    await renderRouter(routes(), { initialUrl: '/ajustes/plus' });
    await screen.findByRole('button', { name: 'Cancelar suscripción' });
    await fireEvent.press(screen.getByText('Plus Total'));
    await fireEvent.press(screen.getByRole('button', { name: 'Suscribirme' }));
    expect(screen.getAllByText('0,00 €').length).toBeGreaterThan(0);
  });

  test('cancelar mantiene las ventajas hasta el final del periodo', async () => {
    const cancelled = { ...subscribed, renewsAt: null, endsAt: inAMonth };
    const calls = mockServer({
      '/v1/plus': [subscribed, cancelled],
      '/v1/plus/cancel': [cancelled],
    });
    await renderRouter(routes(), { initialUrl: '/ajustes/plus' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancelar suscripción' }));
    expect(calls.some((c) => c.path === '/v1/plus/cancel')).toBe(false);
    await fireEvent.press(screen.getAllByRole('button', { name: 'Cancelar suscripción' })[0]!);
    expect(await screen.findByText('Suscripción cancelada')).toBeTruthy();
    expect(calls.some((c) => c.path === '/v1/plus/cancel')).toBe(true);
  });
});

describe('Invitaciones (TRV-13)', () => {
  const invitations: Invitations = {
    code: 'martasoler',
    rewardCents: 500,
    invitations: [
      {
        profile: {
          accountId: '01900000-0000-7000-8000-0000000000a1',
          username: 'jordimas',
          displayName: 'Jordi Mas',
          verified: true,
        },
        status: 'verificada',
        rewardCents: 500,
        invitedAt: new Date().toISOString(),
      },
      {
        profile: {
          accountId: '01900000-0000-7000-8000-0000000000a2',
          username: 'ainapons',
          displayName: 'Aina Pons',
          verified: false,
        },
        status: 'pendiente',
        rewardCents: 0,
        invitedAt: new Date().toISOString(),
      },
    ],
  };

  test('enseña tu enlace, la recompensa y el estado de cada invitación', async () => {
    compileWith();
    signedIn();
    mockServer({ '/v1/invitations': [invitations, invitations] });
    await renderRouter(routes(), { initialUrl: '/ajustes/invitar' });
    expect(await screen.findByText('lumen.app/i/martasoler')).toBeTruthy();
    expect(screen.getByText('+5,00 €')).toBeTruthy();
    expect(screen.getByText('Pendiente de verificar')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Copiar enlace' }));
    expect(await screen.findByRole('button', { name: 'Copiado' })).toBeTruthy();
  });

  test('el enlace de invitación guarda el código y lleva al registro', async () => {
    signedOut();
    await renderRouter(routes(), { initialUrl: '/i/martasoler' });
    await waitFor(() => expect(screen).toHavePathname('/registro'));
    expect(usePendingInvite.getState().code).toBe('martasoler');
  });

  test('con una cuenta ya abierta, el enlace de invitación no se usa', async () => {
    signedIn();
    usePendingInvite.setState({ code: null });
    await renderRouter(routes(), { initialUrl: '/i/martasoler' });
    await waitFor(() => expect(screen).toHavePathname('/inicio'));
    expect(usePendingInvite.getState().code).toBeNull();
  });
});
