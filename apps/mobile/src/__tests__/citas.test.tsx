import type { DatingProfile, DatingStatus, Discover } from '@lumen/contracts';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { mockServer, routes, signedIn, TEST_ACCOUNT } from '@/testing/router';

jest.mock('@/media/photos', () => ({
  pickPhotos: jest.fn(async (limit: number) =>
    Array.from({ length: Math.min(limit, 3) }, (_, i) => ({
      uri: `file:///foto-${i}.jpg`,
      width: 1200,
      height: 1600,
    })),
  ),
  encodePhoto: jest.fn(async () => new Blob(['jpeg'])),
}));

const PHOTOS = [
  '01900000-0000-7000-8000-0000000000a1',
  '01900000-0000-7000-8000-0000000000a2',
  '01900000-0000-7000-8000-0000000000a3',
];
const PREFERENCES = {
  interestedIn: ['mujer', 'hombre', 'no-binario'],
  ageMin: 21,
  ageMax: 34,
  maxDistanceKm: 30,
  expandRange: true,
} satisfies DatingStatus['preferences'];
const PROFILE: DatingProfile = {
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
  photos: PHOTOS,
  answers: [{ prompt: 'domingo', kind: 'texto', text: 'Mercado, vermut y siesta', media: null }],
  completeness: 50,
  own: true,
};
const status = (change: Partial<DatingStatus> = {}): DatingStatus => ({
  verified: true,
  profile: null,
  preferences: PREFERENCES,
  ...change,
});
const photoMedia = (id: string) => ({ id, kind: 'foto', durationMs: null });

beforeEach(signedIn);

describe('Alta en Citas (CIT-02, CIT-03)', () => {
  test('sin identidad verificada se pide verificarla antes de crear el perfil', async () => {
    mockServer({ '/v1/citas/status': [status({ verified: false }), status({ verified: false })] });
    await renderRouter(routes(), { initialUrl: '/citas' });
    expect(await screen.findByText('Aquí todo el mundo es quien dice ser')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Verificar mi identidad' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Crear mi perfil' })).toBeNull();
  });

  test('crea el perfil en tres pasos: sobre ti, fotos y respuestas, y preferencias (CIT-01, CIT-34)', async () => {
    const calls = mockServer({
      '/v1/citas/status': [status(), status(), status()],
      '/v1/citas/media/photo': PHOTOS.map(photoMedia),
      '/v1/citas/profile': [PROFILE],
      '/v1/citas/preferences': [PREFERENCES],
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    await fireEvent.press(await screen.findByText('Amistad'));
    await fireEvent.press(screen.getByRole('button', { name: 'Crear mi perfil' }));

    expect(await screen.findByText('Paso 1 de 3')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Fecha de nacimiento'), '2015-01-01');
    expect(screen.getByText('Tienes que tener 18 años o más.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Fecha de nacimiento'), '2000-03-02');
    await fireEvent.press(screen.getByRole('button', { name: 'Mujer' }));
    await fireEvent.changeText(screen.getByLabelText('Profesión'), 'Enfermera');
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));

    expect(await screen.findByText('Mínimo 3 fotos donde se te vea la cara.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir foto' }));
    expect(await screen.findByLabelText('Foto 3')).toBeTruthy();
    await fireEvent.press(screen.getByText('Añadir otra pregunta'));
    await fireEvent.press(await screen.findByText('Un domingo perfecto es…'));
    await fireEvent.changeText(screen.getByLabelText('Tu respuesta'), 'Mercado, vermut y siesta');
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir respuesta' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Continuar' }));

    expect(await screen.findByText('Paso 3 de 3')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Hombres' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/citas/preferences')?.body).toEqual({
        ...PREFERENCES,
        interestedIn: ['mujer', 'no-binario'],
      }),
    );
    expect(calls.find((c) => c.path === '/v1/citas/profile')?.body).toEqual({
      birthDate: '2000-03-02',
      gender: 'mujer',
      intention: 'amistad',
      job: 'Enfermera',
      city: '',
      photoIds: PHOTOS,
      answers: [{ prompt: 'domingo', kind: 'texto', text: 'Mercado, vermut y siesta' }],
    });
  });
});

describe('Así te ven y preferencias (CIT-01, CIT-34)', () => {
  test('«Así te ven» muestra el perfil propio como lo ven los demás', async () => {
    mockServer({
      '/v1/citas/status': [status({ profile: PROFILE }), status({ profile: PROFILE })],
    });
    await renderRouter(routes(), { initialUrl: '/citas/mi-perfil' });
    expect(await screen.findByText('Marta, 26')).toBeTruthy();
    expect(screen.getByLabelText('Verificado')).toBeTruthy();
    expect(screen.getByText('Pareja estable')).toBeTruthy();
    expect(screen.getByText('Mercado, vermut y siesta')).toBeTruthy();
    expect(screen.getByLabelText('Perfil completo al 50 %')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Editar perfil' })).toBeTruthy();
  });

  test('cambia la distancia y la edad y guarda', async () => {
    const calls = mockServer({
      '/v1/citas/status': [status({ profile: PROFILE })],
      '/v1/citas/preferences': [PREFERENCES],
    });
    await renderRouter(routes(), { initialUrl: '/citas/preferencias' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Más: Distancia máxima' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Menos: Edad hasta' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/citas/preferences')?.body).toEqual({
        ...PREFERENCES,
        maxDistanceKm: 35,
        ageMax: 33,
      }),
    );
  });
});

const LAIA: DatingProfile = {
  ...PROFILE,
  accountId: '01900000-0000-7000-8000-0000000000b1',
  username: 'laiagiro',
  displayName: 'Laia Giró',
  age: 28,
  birthDate: null,
  answers: [{ prompt: 'domingo', kind: 'texto', text: 'Playa y libro', media: null }],
  own: false,
};
const JORDI: DatingProfile = {
  ...LAIA,
  accountId: '01900000-0000-7000-8000-0000000000b2',
  username: 'jordi',
  displayName: 'Jordi Vidal',
  gender: 'hombre',
};
const discoverOf = (cards: Discover['cards'], superlikesLeft = 1): Discover[] =>
  Array.from({ length: 3 }, () => ({ cards, superlikesLeft }));
const withProfile = () => [status({ profile: PROFILE }), status({ profile: PROFILE })];

describe('Descubrir (CIT-05, CIT-06, CIT-07)', () => {
  test('con perfil, la portada es Descubrir: distancia y like destacado a una respuesta', async () => {
    const calls = mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/discover': discoverOf([
        { profile: LAIA, distanceKm: 4 },
        { profile: JORDI, distanceKm: 12 },
      ]),
      '/v1/citas/likes': [{ match: false, superlikesLeft: 0 }],
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    expect(await screen.findByText('Laia, 28')).toBeTruthy();
    expect(screen.getByText('A 4 km')).toBeTruthy();
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/citas/location')?.body).toEqual({
        lat: 41.62,
        lon: 0.62,
      }),
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Me gusta esta respuesta' }));
    expect(await screen.findByText('Dile por qué te gusta')).toBeTruthy();
    expect(screen.getByText('Te queda 1 like destacado gratis esta semana.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Tu mensaje'), 'Yo también leo en la playa');
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar como like destacado' }));

    expect(await screen.findByText('Jordi, 28')).toBeTruthy();
    expect(calls.find((c) => c.path === '/v1/citas/likes')?.body).toEqual({
      targetId: LAIA.accountId,
      item: { kind: 'respuesta', prompt: 'domingo' },
      comment: 'Yo también leo en la playa',
      superlike: true,
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Like destacado a Jordi' }));
    expect(
      await screen.findByText('Ya has usado el like destacado gratis de esta semana.'),
    ).toBeTruthy();
  });

  test('me gusta con match, pasar y sin más perfiles', async () => {
    const calls = mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/discover': discoverOf([
        { profile: LAIA, distanceKm: null },
        { profile: JORDI, distanceKm: null },
      ]),
      '/v1/citas/likes': [{ match: true, superlikesLeft: 1 }],
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Me gusta Laia' }));
    expect(await screen.findByText('¡Os gustáis! Tienes un match con Laia.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Pasar a Jordi' }));
    expect(await screen.findByText('No hay más perfiles por ahora')).toBeTruthy();
    expect(calls.find((c) => c.path === '/v1/citas/passes')?.body).toEqual({
      targetId: JORDI.accountId,
    });
  });
});
