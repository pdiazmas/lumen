import { authedRequest, useSession } from '@/state/session';
import { signedIn } from '@/testing/router';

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
});
