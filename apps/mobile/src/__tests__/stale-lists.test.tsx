import { refreshVisible } from '@/api/visible';
import { act, fireEvent, renderRouter, screen } from '@/testing/render';
import { mockServer, noAnswer, routes, signedIn } from '@/testing/router';
import { LAIA, page, post } from '@/testing/socialFixtures';

type Node = { props: Record<string, unknown> };
const STALE = 'No se ha podido actualizar. Ves lo último que cargó.';
beforeEach(signedIn);

test('recargar Social sin red no quita lo que se estaba viendo', async () => {
  mockServer({ '/v1/social/feed': [page([post()]), noAnswer()] });
  await renderRouter(routes(), { initialUrl: '/social' });
  expect(await screen.findByText('Ya lo has visto todo')).toBeTruthy();
  const [scroll] = screen.root!.queryAll((n: Node) => !!n.props.refreshControl, {} as never);
  const { props } = scroll!.props.refreshControl as { props: { onRefresh: () => void } };
  await act(async () => props.onRefresh());
  expect(await screen.findByText(STALE)).toBeTruthy();
  expect(screen.getByText('Ya lo has visto todo')).toBeTruthy();
});

test('si la página siguiente de Social no llega, se dice', async () => {
  mockServer({ '/v1/social/feed': [{ ...page([post()]), next: '2' }, noAnswer()] });
  await renderRouter(routes(), { initialUrl: '/social' });
  await fireEvent.press(await screen.findByRole('button', { name: 'Ver más' }));
  expect(await screen.findByText('No se ha podido cargar más. Inténtalo de nuevo.')).toBeTruthy();
});

test('lo encontrado sigue a la vista si al volver a la app no hay red', async () => {
  const laia = {
    accountId: LAIA.accountId,
    username: 'laiagiro',
    displayName: 'Laia Giró',
    verified: true,
  };
  mockServer({ '/v1/directory': [{ profiles: [laia] }, noAnswer()] });
  await renderRouter(routes(), { initialUrl: '/buscar' });
  await fireEvent.changeText(screen.getByLabelText('Buscar en LUMEN'), 'laia');
  expect(await screen.findByText('Laia Giró')).toBeTruthy();
  await act(async () => void (await refreshVisible()));
  expect(screen.getByText('Laia Giró')).toBeTruthy();
});
