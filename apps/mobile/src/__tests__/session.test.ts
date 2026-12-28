import { Image } from 'expo-image';
import * as Notifications from 'expo-notifications';
import { AppState } from 'react-native';
import { z } from 'zod';
import { request } from '@/api/client';
import { activeDate, startDate } from '@/pillars/citas/datePlan';
import { DATE_CHECK_ID } from '@/shell/comeBack';
import '@/state/leaveNoTrace';
import { authedRequest, useSession } from '@/state/session';
import { tokenStorage } from '@/state/tokenStorage';
import { signedIn } from '@/testing/router';

/** Una cita avisada a un contacto de confianza. */
const plan = {
  matchId: 'm',
  matchName: 'Laia',
  contactId: 'c',
  contactName: 'Jordi',
  place: 'Lleida',
  startsAt: '2099-12-24T20:00:00.000Z',
  checkAt: null,
};

/** Respuestas en orden: el estado HTTP y, si es un error, su código. */
function server(...replies: { status: number; code?: string; body?: unknown }[]) {
  global.fetch = jest.fn(async () => {
    const { status, code, body } = replies.shift()!;
    return {
      ok: status < 400,
      status,
      json: async () => (code ? { error: { code, message: code } } : body),
    };
  }) as unknown as typeof fetch;
}

const fresh = {
  accessToken: 'acceso-nuevo-0123456789', // gitleaks:allow (token sintético de pruebas)
  accessExpiresAt: '2099-01-01T00:00:00Z',
  refreshToken: 'refresco-nuevo-0123456789', // gitleaks:allow (token sintético de pruebas)
  refreshExpiresAt: '2099-01-01T00:00:00Z',
};

/** Lo que la sesión hace al volver a la app; se engancha al cargarse, antes que ninguna prueba. */
const listeners = jest.mocked(AppState.addEventListener).mock.calls.map(([, run]) => run);
async function comeBack() {
  listeners.forEach((run) => (run as (state: string) => void)('active'));
  await new Promise((done) => setTimeout(done, 0));
}

describe('Renovar la sesión', () => {
  beforeEach(signedIn);

  test('si la llamada repetida falla tras renovar, la sesión sigue abierta', async () => {
    server(
      { status: 401, code: 'UNAUTHENTICATED' },
      { status: 200, body: fresh },
      { status: 404, code: 'NOT_FOUND' },
    );
    await expect(authedRequest('/v1/profiles/x')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(useSession.getState().status).toBe('signedIn');
    expect(useSession.getState().tokens?.accessToken).toBe(fresh.accessToken);
  });

  test('si el servidor rechaza la renovación, se cierra la sesión', async () => {
    server({ status: 401, code: 'UNAUTHENTICATED' }, { status: 401, code: 'UNAUTHENTICATED' });
    await expect(authedRequest('/v1/account')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(useSession.getState().status).toBe('signedOut');
  });

  const reply = (status: number, body: unknown) => ({
    ok: status < 400,
    status,
    json: async () => body,
  });

  test('dos peticiones que caducan a la vez renuevan una sola vez, y las dos siguen', async () => {
    let renewals = 0;
    global.fetch = jest.fn(async (url: string, init: { headers: Record<string, string> }) => {
      if (url.endsWith('/v1/auth/refresh')) {
        renewals += 1;
        return reply(200, fresh);
      }
      return init.headers.Authorization === `Bearer ${fresh.accessToken}`
        ? reply(204, null)
        : reply(401, { error: { code: 'UNAUTHENTICATED', message: '' } });
    }) as unknown as typeof fetch;
    await Promise.all([authedRequest('/v1/uno'), authedRequest('/v1/dos')]);
    // Repetir un refresco ya usado es lo que hace un ladrón: el servidor cerraría la sesión.
    expect(renewals).toBe(1);
    expect(useSession.getState().status).toBe('signedIn');
  });

  test('una petición que caduca justo después de renovar no renueva otra vez', async () => {
    const refreshes: unknown[] = [];
    let release: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => {
      release = resolve;
    });
    global.fetch = jest.fn(async (url: string, init: { headers: Record<string, string> }) => {
      if (url.endsWith('/v1/auth/refresh')) {
        refreshes.push(url);
        return reply(200, fresh);
      }
      // La petición lenta sale con el token viejo y recibe su 401 cuando la otra ya ha renovado.
      if (url.endsWith('/lenta') && !JSON.stringify(init.headers).includes(fresh.accessToken)) {
        await slow;
      }
      return JSON.stringify(init.headers).includes(fresh.accessToken)
        ? reply(200, null)
        : reply(401, { error: { code: 'UNAUTHENTICATED', message: '' } });
    }) as unknown as typeof fetch;
    const late = authedRequest('/v1/lenta');
    await authedRequest('/v1/rapida');
    release();
    await late;
    expect(refreshes).toHaveLength(1);
    expect(useSession.getState().status).toBe('signedIn');
  });
});

describe('Cambiar de cuenta con peticiones a medias (PRI-01)', () => {
  beforeEach(signedIn);
  const reply = (status: number, body: unknown) => ({
    ok: status < 400,
    status,
    json: async () => body,
  });
  /** Un servidor que no contesta hasta que se le dice. */
  function heldServer(answer: () => unknown) {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    global.fetch = jest.fn(async () => {
      await held;
      return answer();
    }) as unknown as typeof fetch;
    return () => release();
  }

  test('lo que se pidió antes de salir se tira', async () => {
    const release = heldServer(() => reply(200, null));
    const late = authedRequest('/v1/account');
    await useSession.getState().signOut();
    release();
    await expect(late).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  test('unos tokens renovados tras salir no vuelven a abrir la sesión', async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let renewing: () => void = () => undefined;
    const started = new Promise<void>((resolve) => {
      renewing = resolve;
    });
    global.fetch = jest.fn(async (url: string) => {
      if (!url.endsWith('/v1/auth/refresh')) {
        return reply(401, { error: { code: 'UNAUTHENTICATED', message: '' } });
      }
      renewing();
      await held;
      return reply(200, fresh);
    }) as unknown as typeof fetch;
    const late = authedRequest('/v1/account');
    await started;
    await useSession.getState().signOut();
    release();
    await expect(late).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(useSession.getState()).toMatchObject({ status: 'signedOut', tokens: null });
    expect(await tokenStorage.load()).toBeNull();
  });

  test('si el llavero no deja guardar los tokens nuevos, la sesión sigue', async () => {
    jest.spyOn(tokenStorage, 'save').mockRejectedValueOnce(new Error('llavero'));
    server(
      { status: 401, code: 'UNAUTHENTICATED' },
      { status: 200, body: fresh },
      { status: 200, body: null },
    );
    await authedRequest('/v1/account');
    expect(useSession.getState().tokens?.accessToken).toBe(fresh.accessToken);
    // Al volver a la app se guardan: si no, la próxima vez se abriría con los ya gastados.
    expect(await tokenStorage.load()).not.toEqual(fresh);
    await comeBack();
    expect(await tokenStorage.load()).toEqual(fresh);
  });

  test('si el llavero no se deja leer, no se borra nada y se lee al volver a la app (S3-04)', async () => {
    await tokenStorage.save(fresh);
    useSession.setState({ status: 'loading', tokens: null, account: null });
    jest.spyOn(tokenStorage, 'load').mockRejectedValueOnce(new Error('bloqueado'));
    await useSession.getState().restore();
    expect(useSession.getState().status).toBe('signedOut');
    await comeBack();
    expect(useSession.getState()).toMatchObject({ status: 'signedIn', tokens: fresh });
  });

  test('unos tokens guardados con otro formato no abren una sesión rota', async () => {
    await tokenStorage.save({ viejo: true } as never);
    await useSession.getState().restore();
    expect(useSession.getState().status).toBe('signedOut');
    expect(await tokenStorage.load()).toBeNull();
  });

  test('al salir no queda ningún recordatorio programado ni fotos guardadas (PRI-02)', async () => {
    const clearDisk = jest.spyOn(Image, 'clearDiskCache');
    await useSession.getState().signOut();
    await new Promise((done) => setTimeout(done, 0));
    expect(Notifications.cancelAllScheduledNotificationsAsync).toHaveBeenCalled();
    expect(clearDisk).toHaveBeenCalled();
  });

  test('si la sesión la cierra el servidor en plena cita, la cita y su pregunta siguen (AVI-03)', async () => {
    await startDate({ sendText: jest.fn() } as never, plan, { share: '', check: '' });
    const { account, tokens } = useSession.getState();
    jest
      .mocked(Notifications.getAllScheduledNotificationsAsync)
      .mockResolvedValueOnce([{ identifier: DATE_CHECK_ID }, { identifier: 'volver-1' }] as never);
    jest.mocked(Notifications.cancelAllScheduledNotificationsAsync).mockClear();
    jest.mocked(Notifications.cancelScheduledNotificationAsync).mockClear();
    await useSession.getState().signOut({ expelled: true });
    await new Promise((done) => setTimeout(done, 0));
    expect(Notifications.cancelAllScheduledNotificationsAsync).not.toHaveBeenCalled();
    expect(jest.mocked(Notifications.cancelScheduledNotificationAsync).mock.calls).toEqual([
      ['volver-1'],
    ]);
    await useSession.getState().signIn(tokens!, account!);
    expect(await activeDate()).toMatchObject(plan);
    await useSession.getState().signOut();
    await useSession.getState().signIn(tokens!, account!);
    expect(await activeDate()).toBeNull();
  });

  test('la cita guardada por otra cuenta no se enseña y se borra (PRI-04)', async () => {
    await startDate({ sendText: jest.fn() } as never, plan, { share: '', check: '' });
    expect(await activeDate()).toMatchObject(plan);
    const { account } = useSession.getState();
    useSession.setState({ account: { ...account!, id: '01900000-0000-7000-8000-0000000000ff' } });
    expect(await activeDate()).toBeNull();
    useSession.setState({ account });
    expect(await activeDate()).toBeNull();
  });
});

test('una red que muere a mitad del cuerpo no deja la petición colgada (ROB-02)', async () => {
  jest.useFakeTimers();
  global.fetch = jest.fn(async () => ({
    ok: true,
    status: 200,
    json: () => new Promise(() => undefined),
  })) as unknown as typeof fetch;
  const lost = expect(request('/v1/health', { schema: z.unknown() })).rejects.toMatchObject({
    code: 'NETWORK',
  });
  await jest.advanceTimersByTimeAsync(15_000);
  await lost;
  jest.useRealTimers();
});
