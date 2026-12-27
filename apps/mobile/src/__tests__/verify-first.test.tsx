/** Lo que pide la identidad verificada lo dice, en vez de culpar a la conexión (NUC-06). */
import { renderRouter, screen } from '@/testing/render';
import { mockServer, routes, serverFailure, signedIn } from '@/testing/router';

beforeEach(signedIn);

test.each([
  ['/trabajo/candidaturas', '/v1/trabajo/applications'],
  ['/trabajo/empresas', '/v1/trabajo/employer/companies'],
  ['/citas/likes', '/v1/citas/likes/received'],
  ['/citas/matches', '/v1/citas/matches'],
])('%s, sin verificar, lleva a verificarse', async (initialUrl, path) => {
  mockServer({ [path]: [serverFailure(403, 'FORBIDDEN')] });
  await renderRouter(routes(), { initialUrl });
  expect(await screen.findByRole('button', { name: 'Verificar' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
});
