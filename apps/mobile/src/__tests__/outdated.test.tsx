import { APP_CONTRACT, APP_CONTRACT_HEADER, HealthResponseSchema } from '@lumen/contracts';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { request, useOutdated } from '@/api/client';
import { useAction } from '@/api/useAction';
import { OutdatedScreen } from '@/shell/CrashScreen';
import { act, renderHook } from '@/testing/render';

const answer = (status: number, body: unknown) => {
  global.fetch = jest.fn(async () => ({
    ok: status < 400,
    status,
    json: async () => body,
  })) as unknown as typeof fetch;
};
const health = () => request('/v1/health', { schema: HealthResponseSchema });

test('cada petición dice qué contrato entiende la app', async () => {
  answer(200, { status: 'ok', version: '1', pillars: [] });
  await health();
  expect(fetch).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({
      headers: expect.objectContaining({ [APP_CONTRACT_HEADER]: String(APP_CONTRACT) }),
    }),
  );
});

test('si el servidor ya no atiende a esta versión, se pide actualizar', async () => {
  answer(426, { error: { code: 'APP_OUTDATED', message: 'Actualiza LUMEN para seguir.' } });
  await expect(health()).rejects.toMatchObject({ code: 'APP_OUTDATED' });
  expect(useOutdated.getState().outdated).toBe(true);
  await render(<OutdatedScreen />);
  expect(screen.getByText('Actualiza LUMEN')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
  expect(useOutdated.getState().outdated).toBe(false);
});

test('una respuesta que no se entiende no invita a repetir el envío (VER-03)', async () => {
  answer(200, { status: 'otra cosa' });
  const { result } = await renderHook(() => useAction(health));
  await act(() => result.current.run());
  expect(result.current.error).toContain('antes de repetir');
  expect(useOutdated.getState().outdated).toBe(false);
});
