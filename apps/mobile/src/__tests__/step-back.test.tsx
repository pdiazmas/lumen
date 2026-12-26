/** El botón Atrás del móvil y la flecha hacen lo mismo en los flujos por pasos (R8-05). */
import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from '@/testing/render';
import { mockServer, routes, signedIn } from '@/testing/router';

beforeEach(() => {
  signedIn();
  mockServer({});
});
/** Lo que manda el sistema al pulsar Atrás o deslizar desde el borde. */
const back = () => act(async () => router.back());

async function openCapture() {
  await renderRouter(routes(), { initialUrl: '/ajustes' });
  await act(async () => router.push('/verificacion/captura?sessionId=1'));
  await fireEvent.press(screen.getByRole('button', { name: 'Hacer la foto' }));
  expect(screen.getByText('Ahora el reverso del DNI')).toBeTruthy();
}

test('Atrás vuelve al paso anterior, y desde el primero sale', async () => {
  await openCapture();
  await back();
  expect(screen).toHavePathname('/verificacion/captura');
  expect(screen.getByText('Coloca el anverso del DNI dentro del marco')).toBeTruthy();
  await back();
  expect(screen).toHavePathname('/ajustes');
});

test('cambiar de sección a medias sí sale', async () => {
  await openCapture();
  await fireEvent.press(screen.getByTestId('tab-comida'));
  expect(screen).toHavePathname('/comida');
});
