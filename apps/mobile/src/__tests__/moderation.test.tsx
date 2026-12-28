import type { Decision, MyModeration } from '@lumen/contracts';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { mockServer, routes, signedIn } from '@/testing/router';

const ADRIAN = '01900000-0000-7000-8000-0000000000ad';
const CASE_MINE = '01900000-0000-7000-8000-0000000000c1';
const CASE_ON_ME = '01900000-0000-7000-8000-0000000000c2';

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const decision = (change: Partial<Decision> = {}): Decision => ({
  action: 'cerrar',
  ground: 'condiciones',
  statement: 'Tu publicación muestra datos personales de otra persona sin su permiso.',
  automatedDetection: false,
  decidedAt: daysAgo(2),
  appealUntil: new Date(Date.now() + 100 * 86_400_000).toISOString(),
  ...change,
});

beforeEach(signedIn);

describe('Denunciar en todo LUMEN (TRV-07)', () => {
  test('elige un motivo, bloquea si se pide y confirma el envío', async () => {
    const calls = mockServer({});
    await renderRouter(routes(), { initialUrl: `/seguridad/denunciar/${ADRIAN}` });
    expect(
      await screen.findByText(
        'No le diremos a esa persona quién la ha denunciado. Lo revisa alguien del equipo.',
      ),
    ).toBeTruthy();
    await fireEvent.press(screen.getByText('Suplantación de identidad'));
    await fireEvent.press(
      screen.getByRole('button', { name: 'Bloquear también a esta persona en todo LUMEN' }),
    );
    await fireEvent.press(screen.getByText('Continuar'));
    expect(
      await screen.findByText('Gracias. Revisaremos tu denuncia y te contaremos qué hicimos.'),
    ).toBeTruthy();
    expect(calls.find((c) => c.path === '/v1/reports')?.body).toEqual({
      accountId: ADRIAN,
      reason: 'suplantacion',
      block: true,
    });
  });
});

describe('Tus denuncias y reclamaciones (CUM-02)', () => {
  const mine: MyModeration = {
    reports: [
      {
        caseId: CASE_MINE,
        origin: 'citas',
        target: 'perfil',
        reason: 'suplantacion',
        reportedAt: daysAgo(3),
        closed: true,
        decision: decision({ statement: '' }),
        appeal: null,
        appealResolution: null,
      },
    ],
    decisions: [
      {
        caseId: CASE_ON_ME,
        origin: 'social',
        target: 'publicacion',
        reason: 'acoso',
        decision: decision({ action: 'retirar', automatedDetection: true, decidedAt: daysAgo(1) }),
        appeal: null,
        appealResolution: null,
      },
    ],
  };

  test('a quien denunció le cuenta el resultado; a la persona afectada, los motivos', async () => {
    mockServer({ '/v1/moderation': [mine] });
    await renderRouter(routes(), { initialUrl: '/seguridad/denuncias' });
    expect(await screen.findByText('Decisiones sobre tu cuenta')).toBeTruthy();
    expect(screen.getByText('Decisión: Publicación')).toBeTruthy();
    expect(screen.getByText('Hemos retirado el contenido.')).toBeTruthy();
    expect(screen.getByText(decision().statement)).toBeTruthy();
    // Dónde más se puede reclamar (DSA, artículos 17 y 21).
    expect(screen.getByText(/litigios certificado o a los tribunales/)).toBeTruthy();
    expect(screen.getByText('Se basa en los Términos y condiciones de LUMEN.')).toBeTruthy();
    expect(
      screen.getByText('Se detectó de forma automática y lo decidió una persona del equipo.'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByText('Perfil en Citas'));
    expect(screen.getByText('Qué hicimos: Perfil en Citas')).toBeTruthy();
    expect(
      screen.getByText(
        'Comprobamos que incumplía nuestras normas y cerramos la cuenta. Gracias por avisar.',
      ),
    ).toBeTruthy();
  });

  test('se lee la respuesta a una reclamación, también si el caso vuelve a revisión', async () => {
    const appealed = {
      appeal: 'revocada',
      appealResolution: 'Tenías razón: lo revisamos otra vez.',
    };
    const [report] = mine.reports;
    mockServer({
      '/v1/moderation': [
        { reports: [{ ...report, ...appealed, closed: false, decision: null }], decisions: [] },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/seguridad/denuncias' });
    await fireEvent.press(await screen.findByText('Perfil en Citas'));
    expect(screen.getByText('Respuesta a tu reclamación')).toBeTruthy();
    expect(screen.getByText(appealed.appealResolution)).toBeTruthy();
  });

  test('si la cuenta denunciada ya no existe, la denuncia no se queda en revisión', async () => {
    const [report] = mine.reports;
    mockServer({ '/v1/moderation': [{ reports: [{ ...report, decision: null }], decisions: [] }] });
    await renderRouter(routes(), { initialUrl: '/seguridad/denuncias' });
    await fireEvent.press(await screen.findByText('Perfil en Citas'));
    expect(screen.getByText('Resuelta')).toBeTruthy();
    expect(screen.getByText(/ya no existe/)).toBeTruthy();
  });

  test('reclamar una decisión manda el texto y se confirma', async () => {
    const calls = mockServer({ '/v1/moderation': [mine, mine] });
    await renderRouter(routes(), { initialUrl: '/seguridad/denuncias' });
    await fireEvent.press(await screen.findByText('Reclamar una decisión'));
    await fireEvent.changeText(
      screen.getByLabelText('Cuéntanos por qué no estás de acuerdo'),
      'No',
    );
    await fireEvent.press(screen.getByText('Enviar reclamación'));
    expect(await screen.findByText('Explícalo con al menos 10 letras.')).toBeTruthy();
    await fireEvent.changeText(
      screen.getByLabelText('Cuéntanos por qué no estás de acuerdo'),
      'Era una foto mía y la publiqué con permiso.',
    );
    await fireEvent.press(screen.getByText('Enviar reclamación'));
    expect(
      await screen.findByText(
        'Hemos recibido tu reclamación. La revisará otra persona del equipo.',
      ),
    ).toBeTruthy();
    await waitFor(() =>
      expect(calls.find((c) => c.path === `/v1/moderation/${CASE_ON_ME}/appeals`)?.body).toEqual({
        text: 'Era una foto mía y la publiqué con permiso.',
        id: expect.any(String),
        decidedAt: expect.any(String),
      }),
    );
  });

  test('el aviso de una decisión lleva a tus denuncias', async () => {
    mockServer({
      '/v1/notices': [
        {
          notices: [
            {
              id: 'seguridad.decision:1',
              topic: 'seguridad',
              kind: 'seguridad.decision',
              actors: [],
              others: 0,
              ref: CASE_MINE,
              detail: 'cerrar',
              at: daysAgo(0),
            },
          ],
          unread: 1,
        },
      ],
      '/v1/moderation': [mine],
    });
    await renderRouter(routes(), { initialUrl: '/notificaciones' });
    await fireEvent.press(await screen.findByText('Hemos revisado una denuncia'));
    expect(screen).toHavePathname('/seguridad/denuncias');
  });
});
