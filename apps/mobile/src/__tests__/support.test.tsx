import type { SupportCase, SupportThread } from '@lumen/contracts';
import { compileWith } from '@/testing/pillars';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { usePreferences } from '@/state/preferences';
import { mockServer, routes, serverFailure, signedIn, signedOut } from '@/testing/router';

const CASE = '01900000-0000-7000-8000-0000000000e1';
const OLD = '01900000-0000-7000-8000-0000000000e2';
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

const open: SupportCase = {
  id: CASE,
  ref: 'S-48213',
  topic: 'nucleo',
  subject: 'No puedo cambiar mi usuario',
  status: 'en-revision',
  awaiting: 'equipo',
  waitingSince: hoursAgo(1),
  openedAt: hoursAgo(2),
  updatedAt: hoursAgo(1),
};
const resolved: SupportCase = {
  ...open,
  id: OLD,
  ref: 'S-48100',
  subject: 'Error al subir una foto',
  status: 'resuelto',
  awaiting: 'persona',
  waitingSince: null,
};
const thread: SupportThread = {
  case: open,
  messages: [
    {
      id: '01900000-0000-7000-8000-0000000000f1',
      from: 'persona',
      staffName: null,
      text: 'Me da error al cambiar el usuario.',
      sentAt: hoursAgo(2),
    },
    {
      id: '01900000-0000-7000-8000-0000000000f2',
      from: 'equipo',
      staffName: 'Núria',
      text: 'Hola, Marta. Lo estoy mirando.',
      sentAt: hoursAgo(1),
    },
  ],
};

describe('Ayuda y soporte (TRV-08, TRV-15)', () => {
  beforeEach(signedIn);

  test('enseña tus casos, las guías de los pilares que existen y busca en ellas', async () => {
    compileWith();
    mockServer({
      '/v1/support/cases': [
        [open, resolved],
        [open, resolved],
      ],
    });
    await renderRouter(routes(), { initialUrl: '/ayuda' });
    expect(await screen.findByText('No puedo cambiar mi usuario')).toBeTruthy();
    expect(screen.getByText('En revisión · Respuesta antes de 24 h')).toBeTruthy();
    expect(screen.getByText(/^Resuelto el /)).toBeTruthy();
    expect(screen.getByText('Cuenta y seguridad')).toBeTruthy();
    expect(screen.getByText('Citas y seguridad')).toBeTruthy();
    // Banco y Comida ya tienen guía propia.
    expect(screen.getByText('Banco y pagos')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('¿En qué te ayudamos?'), 'codigo');
    await fireEvent.press(await screen.findByText('No me llega el código'));
    expect(screen).toHavePathname('/ayuda/guia/nucleo');
    expect(screen.getByText(/Si entras con passkey, no necesitas código/)).toBeTruthy();
  });

  test('volver a escribir no reinicia el plazo de respuesta', async () => {
    const waiting = { ...open, waitingSince: hoursAgo(30), updatedAt: hoursAgo(0) };
    mockServer({ '/v1/support/cases': [[waiting], [waiting]] });
    await renderRouter(routes(), { initialUrl: '/ayuda' });
    expect(
      await screen.findByText('En revisión · Vamos con retraso, te contestaremos'),
    ).toBeTruthy();
  });

  test.each([
    ['/ayuda', '/v1/support/cases'],
    [`/ayuda/caso/${CASE}`, `/v1/support/cases/${CASE}`],
  ])('si %s no carga, lo dice y deja reintentar', async (initialUrl, path) => {
    const down = serverFailure(500, 'INTERNAL');
    mockServer({ [path]: [down, down, down] });
    await renderRouter(routes(), { initialUrl });
    expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeTruthy();
  });

  test('abrir un caso manda tema, asunto y texto y lleva a su chat', async () => {
    compileWith();
    const calls = mockServer({
      '/v1/support/cases': [[], open],
      [`/v1/support/cases/${CASE}`]: [thread, thread],
    });
    await renderRouter(routes(), { initialUrl: '/ayuda/nuevo' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Citas' }));
    await fireEvent.changeText(screen.getByLabelText('Asunto'), 'No veo perfiles');
    await fireEvent.changeText(
      screen.getByLabelText('Cuéntanos qué pasa'),
      'Descubrir sale vacío desde ayer.',
    );
    await fireEvent.press(screen.getByText('Abrir caso'));
    expect(await screen.findByText('Caso S-48213')).toBeTruthy();
    expect(calls.find((c) => c.path === '/v1/support/cases' && c.body)?.body).toEqual({
      id: expect.any(String),
      topic: 'citas',
      subject: 'No veo perfiles',
      text: 'Descubrir sale vacío desde ayer.',
    });
  });

  test('con 5 casos esperando respuesta no deja abrir otro; los contestados no cuentan', async () => {
    const five = Array.from({ length: 5 }, (_, i) => ({ ...open, id: `${CASE.slice(0, -1)}${i}` }));
    const answered = { ...open, id: OLD, waitingSince: null };
    mockServer({
      '/v1/support/cases': [
        [...five, answered],
        [...five, answered],
      ],
    });
    await renderRouter(routes(), { initialUrl: '/ayuda/nuevo' });
    expect(await screen.findByText('Tienes 5 casos esperando respuesta')).toBeTruthy();
  });

  test('el chat avisa de que soporte no pide códigos y envía lo que escribes', async () => {
    const calls = mockServer({ [`/v1/support/cases/${CASE}`]: [thread, thread, thread] });
    await renderRouter(routes(), { initialUrl: `/ayuda/caso/${CASE}` });
    expect(await screen.findByText('Soporte nunca te pedirá códigos ni contraseñas')).toBeTruthy();
    expect(screen.getByText('Hola, Marta. Lo estoy mirando.')).toBeTruthy();
    expect(screen.getByText('Núria, de soporte')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Escribe a soporte'), 'Gracias, espero.');
    await fireEvent.press(screen.getByLabelText('Enviar'));
    await waitFor(() =>
      expect(calls.find((c) => c.path === `/v1/support/cases/${CASE}/messages`)?.body).toEqual({
        id: expect.any(String),
        text: 'Gracias, espero.',
      }),
    );
  });

  test('reintentar manda el mismo id; con el límite por hora se dice cuánto falta (CON-02, CON-09)', async () => {
    const path = `/v1/support/cases/${CASE}/messages`;
    const calls = mockServer({
      [`/v1/support/cases/${CASE}`]: Array.from({ length: 6 }, () => thread),
      [path]: [
        serverFailure(500, 'INTERNAL'),
        serverFailure(429, 'RATE_LIMITED', { 'Retry-After': '1500' }),
      ],
    });
    await renderRouter(routes(), { initialUrl: `/ayuda/caso/${CASE}` });
    const send = async () => fireEvent.press(await screen.findByLabelText('Enviar'));
    const written = () => calls.filter((c) => c.path === path).map((c) => c.body as { id: string });
    await fireEvent.changeText(await screen.findByLabelText('Escribe a soporte'), 'Hola');
    await send();
    await waitFor(() => expect(written()).toHaveLength(1));
    await send();
    expect(
      await screen.findByText('Demasiados intentos. Vuelve a probar dentro de 25 minutos.'),
    ).toBeTruthy();
    await send();
    await waitFor(() => expect(written()).toHaveLength(3));
    await waitFor(() => expect(screen.getByLabelText('Escribe a soporte').props.value).toBe(''));
    await fireEvent.changeText(screen.getByLabelText('Escribe a soporte'), 'Hola');
    await send();
    await waitFor(() => expect(written()).toHaveLength(4));
    const [first, second, third, again] = written();
    expect([second!.id, third!.id]).toEqual([first!.id, first!.id]);
    expect(again!.id).not.toBe(first!.id);
  });

  test('sin poder entrar se escribe con un correo, y dice adónde llegará la respuesta (USO-05)', async () => {
    await signedOut();
    const calls = mockServer({ '/v1/support/contact': [{ ref: 'S-7' }] });
    await renderRouter(routes(), { initialUrl: '/recuperar' });
    await fireEvent.press(await screen.findByText('Hablar con soporte'));
    await waitFor(() => expect(screen).toHavePathname('/recuperar/soporte'));
    await fireEvent.changeText(screen.getByLabelText('Asunto'), 'No puedo entrar');
    await fireEvent.changeText(screen.getByLabelText('Cuéntanos qué pasa'), 'He perdido el móvil.');
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar' }));
    expect(screen.getByText('Revisa el correo: parece incompleto.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Tu correo'), 'marta@example.test');
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar' }));
    expect(await screen.findByText('Lo hemos recibido: S-7')).toBeTruthy();
    expect(calls.at(-1)!.body).toMatchObject({ email: 'marta@example.test', language: 'es' });
  });

  test('un caso que esta versión no entiende no esconde los demás (CON-01)', async () => {
    const strange = { ...open, id: OLD, status: 'en-otro-sitio' };
    mockServer({ '/v1/support/cases': [[strange, open]] });
    await renderRouter(routes(), { initialUrl: '/ayuda' });
    expect(await screen.findByText('No puedo cambiar mi usuario')).toBeTruthy();
  });

  test('el aviso de una respuesta de soporte lleva al caso', async () => {
    mockServer({
      '/v1/notices': [
        {
          notices: [
            {
              id: `seguridad.soporte:${CASE}`,
              topic: 'seguridad',
              kind: 'seguridad.soporte',
              actors: [],
              others: 0,
              ref: CASE,
              detail: null,
              at: hoursAgo(0),
            },
          ],
          unread: 1,
        },
      ],
      [`/v1/support/cases/${CASE}`]: [thread, thread],
    });
    await renderRouter(routes(), { initialUrl: '/notificaciones' });
    await fireEvent.press(await screen.findByText('Soporte ha contestado a tu caso'));
    expect(screen).toHavePathname(`/ayuda/caso/${CASE}`);
  });
});

describe('Accesibilidad (TRV-10)', () => {
  beforeEach(signedIn);

  test('cada opción cambia la preferencia y el tamaño del texto lleva a su ajuste', async () => {
    await renderRouter(routes(), { initialUrl: '/ajustes/accesibilidad' });
    await fireEvent.press(await screen.findByRole('switch', { name: 'Reducir movimiento' }));
    await fireEvent.press(screen.getByRole('switch', { name: 'Texto en negrita' }));
    await fireEvent.press(
      screen.getByRole('switch', { name: 'Subtítulos en los vídeos que los llevan' }),
    );
    expect(usePreferences.getState().accessibility).toMatchObject({
      reduceMotion: true,
      boldText: true,
      captions: false,
      highContrast: false,
    });
    await fireEvent.press(screen.getByText('Tamaño del texto'));
    expect(screen).toHavePathname('/ajustes/idioma');
  });
});

describe('Información legal y aviso de contenido ilegal (TRV-16, CUM-02)', () => {
  beforeEach(signedOut);

  test('los documentos se leen sin cuenta y avisan de que son un borrador', async () => {
    await renderRouter(routes(), { initialUrl: '/legal' });
    expect(await screen.findByText('Versión de diciembre de 2026')).toBeTruthy();
    await fireEvent.press(screen.getByText('Política de privacidad'));
    expect(await screen.findByText('Borrador de prueba')).toBeTruthy();
    expect(screen.getByText('Tus derechos')).toBeTruthy();
  });

  test('borrar la cuenta se explica sin entrar, y se puede escribir a soporte (NUC-23)', async () => {
    await renderRouter(routes(), { initialUrl: '/legal/borrar-cuenta' });
    expect(await screen.findByText('Qué se guarda y cuánto')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ya tengo cuenta' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Hablar con soporte' }));
    await waitFor(() => expect(screen).toHavePathname('/recuperar/soporte'));
  });

  test('la protección de menores se lee sin entrar y lleva al aviso (CUM-02)', async () => {
    await renderRouter(routes(), { initialUrl: '/legal/proteccion-menores' });
    expect(await screen.findByText('Tolerancia cero')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Contenido ilegal' }));
    await waitFor(() => expect(screen).toHavePathname('/legal/aviso'));
  });

  test('las condiciones de Comida llevan sus cifras (R5A-08)', async () => {
    compileWith();
    await renderRouter(routes(), { initialUrl: '/legal/terminos' });
    expect(await screen.findByText(/durante los primeros 2 minutos.*tienes 24 horas/)).toBeTruthy();
    expect(screen.getByText(/hasta 20 € se puede devolver al momento/)).toBeTruthy();
  });

  test('las comisiones son las que se cobran, y no se promete garantía sobre dinero de prueba (USO-22)', async () => {
    compileWith();
    await renderRouter(routes(), { initialUrl: '/legal/comisiones' });
    expect(
      await screen.findByText(
        /paga a LUMEN el 10 % de los platos vendidos\. El precio del envío .* es para LUMEN/,
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(/el 10 % del precio de los productos, sin contar el envío.* un 5 % más/),
    ).toBeTruthy();
    expect(screen.getByText(/el dinero de Banco es inventado/)).toBeTruthy();
  });

  test('las licencias incluyen el cifrado y se leen enteras, con su copyright', async () => {
    await renderRouter(routes(), { initialUrl: '/legal/licencias' });
    await fireEvent.press(await screen.findByText('vodozemac'));
    expect(await screen.findByText('Licencia de vodozemac')).toBeTruthy();
    expect(screen.getByText(/0\.12\.0 · Apache-2\.0/)).toBeTruthy();
    expect(screen.getByText(/Apache License/)).toBeTruthy();
  });

  test('el aviso de la DSA se envía sin sesión, con nombre y correo opcionales', async () => {
    const calls = mockServer({});
    await renderRouter(routes(), { initialUrl: '/legal/aviso' });
    await fireEvent.changeText(
      await screen.findByLabelText('Enlace al contenido'),
      'lumen.example/p/123',
    );
    await fireEvent.changeText(
      screen.getByLabelText('Por qué es ilegal'),
      'Vende entradas falsas para un concierto.',
    );
    await fireEvent.press(
      screen.getByRole('button', {
        name: 'Creo de buena fe que la información es correcta y completa',
      }),
    );
    // Al enviar se dice qué falta, y no se manda nada.
    await fireEvent.press(screen.getByText('Enviar aviso'));
    expect(screen.getByText('Escribe tu nombre')).toBeTruthy();
    expect(screen.getByText('Escribe un correo válido')).toBeTruthy();
    expect(screen.queryByText('Pega el enlace completo, por ejemplo https://…')).toBeNull();
    expect(calls).toHaveLength(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Trata de abuso sexual infantil' }));
    await fireEvent.press(screen.getByText('Enviar aviso'));
    expect(await screen.findByText('Aviso recibido')).toBeTruthy();
    expect(calls[0]).toMatchObject({
      path: '/v1/illegal-content',
      body: {
        url: 'https://lumen.example/p/123',
        explanation: 'Vende entradas falsas para un concierto.',
        childAbuse: true,
        name: null,
        email: null,
        goodFaith: true,
        language: 'es',
      },
    });
  });
});
