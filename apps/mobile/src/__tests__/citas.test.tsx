import type { DatingProfile, DatingStatus } from '@lumen/contracts';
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
  test('con perfil, la portada lo muestra como lo ven los demás', async () => {
    mockServer({
      '/v1/citas/status': [status({ profile: PROFILE }), status({ profile: PROFILE })],
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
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
