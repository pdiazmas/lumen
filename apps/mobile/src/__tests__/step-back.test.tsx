/** El botón Atrás del móvil y la flecha hacen lo mismo en los flujos por pasos (R8-05). */
import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from '@/testing/render';
import { mockServer, routes, signedIn, TEST_ACCOUNT } from '@/testing/router';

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

const STATUS = {
  verified: true,
  profile: {
    accountId: TEST_ACCOUNT.id,
    username: 'martasoler',
    displayName: 'Marta Soler',
    verified: true,
    age: 26,
    birthDate: '2000-03-02',
    gender: 'mujer',
    intention: 'pareja',
    job: 'Enfermera',
    city: 'Lleida',
    photos: [1, 2, 3].map((n) => `01900000-0000-7000-8000-0000000000a${n}`),
    answers: [{ prompt: 'domingo', kind: 'texto', text: 'Mercado', media: null }],
    opener: null,
    completeness: 50,
    own: true,
  },
  preferences: {
    interestedIn: ['mujer'],
    ageMin: 21,
    ageMax: 34,
    maxDistanceKm: 30,
    expandRange: true,
    intentions: [],
  },
  visibility: { paused: false, incognito: false },
  located: false,
  plan: 'gratis',
  planFromPlus: false,
  ownPlan: 'gratis' as const,
  former: null,
  restricted: false,
};

test('en el perfil de Citas retrocede un paso sin perder lo escrito', async () => {
  mockServer({ '/v1/citas/status': [STATUS, STATUS, STATUS] });
  await renderRouter(routes(), { initialUrl: '/ajustes' });
  await act(async () => router.push('/citas/perfil'));
  await fireEvent.changeText(await screen.findByLabelText('Profesión'), 'Piloto');
  await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
  expect(screen.getByText('Paso 2 de 3')).toBeTruthy();
  await back();
  expect(screen.getByText('Paso 1 de 3')).toBeTruthy();
  expect(screen.getByDisplayValue('Piloto')).toBeTruthy();
  await back();
  expect(screen).toHavePathname('/ajustes');
});

test('cambiar de sección a medias sí sale', async () => {
  mockServer({ '/v1/citas/status': [STATUS, STATUS, STATUS, STATUS] });
  await renderRouter(routes(), { initialUrl: '/ajustes' });
  await act(async () => router.push('/citas/perfil'));
  await fireEvent.press(await screen.findByRole('button', { name: 'Continuar' }));
  expect(screen.getByText('Paso 2 de 3')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('section-likes'));
  expect(screen).toHavePathname('/citas/likes');
});

test('en una colección guardada vuelve a la lista de colecciones', async () => {
  const id = '01900000-0000-7000-8000-0000000000c1';
  const saved = {
    all: { count: 1, cover: null },
    collections: [{ id, name: 'Viajes', count: 1, cover: null }],
  };
  // La lista se vuelve a pedir al entrar en la colección y al volver.
  mockServer({ '/v1/social/saved': [saved, saved, saved, saved] });
  await renderRouter(routes(), { initialUrl: '/ajustes' });
  await act(async () => router.push('/social/guardados'));
  await fireEvent.press(await screen.findByRole('button', { name: /^Viajes/ }));
  expect(screen.queryByRole('button', { name: /^Todo/ })).toBeNull();
  await back();
  expect(screen).toHavePathname('/social/guardados');
  expect(await screen.findByRole('button', { name: /^Todo/ })).toBeTruthy();
});
