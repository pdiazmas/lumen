import { Logger } from '@nestjs/common';
import { DiditVerifier } from './didit';

const SESSION = '11111111-1111-4111-8111-111111111111';
const today = () => new Date('2026-12-29T12:00:00Z');
const verifier = new DiditVerifier({ apiKey: 'clave-de-prueba', workflowId: SESSION }, today);

/** Lo que contesta Didit, con datos personales que LUMEN no debe sacar de aquí. */
const decision = (status: string, birthDate: string | null, face = 'Approved', risks = ['X']) => ({
  session_id: SESSION,
  status,
  id_verifications: [
    {
      status: status === 'Declined' ? 'Declined' : 'Approved',
      full_name: 'Marta Soler',
      document_number: '00000000T',
      date_of_birth: birthDate,
      warnings: risks.map((risk) => ({ risk, short_description: 'texto' })),
    },
  ],
  liveness_checks: [{ status: 'Approved', score: 95.4 }],
  face_matches: [{ status: face, score: 71 }],
  nfc_verifications: null,
});

describe('verificación real con Didit (NUC-05, NUC-06, SEC-15)', () => {
  const fetchMock = jest.spyOn(globalThis, 'fetch');
  const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation();
  const answers = (body: unknown, status = 200) =>
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
  beforeEach(() => jest.clearAllMocks());
  afterAll(() => jest.restoreAllMocks());

  test('empieza en la página de Didit sin mandar más que la referencia de la cuenta', async () => {
    answers({ session_id: SESSION, url: 'https://verify.didit.me/session/abc', extra: 1 }, 201);
    expect(await verifier.start('cuenta-1')).toEqual({
      sessionId: SESSION,
      url: 'https://verify.didit.me/session/abc',
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://verification.didit.me/v3/session/');
    expect(init!.headers).toMatchObject({ 'x-api-key': 'clave-de-prueba' });
    expect(JSON.parse(init!.body as string)).toEqual({
      workflow_id: SESSION,
      vendor_data: 'cuenta-1',
      callback: 'lumen://verificacion',
      callback_method: 'both',
      session_expiration_time: 3600,
    });
  });

  test.each([
    ['aprobada', decision('Approved', '1999-01-01'), 'approved', true],
    ['cumple 18 mañana', decision('Approved', '2008-12-30'), 'approved', false],
    ['cumple 18 hoy', decision('Approved', '2008-12-29'), 'approved', true],
    ['aprobada sin fecha legible', decision('Approved', null), 'needs_review', null],
    ['en revisión', decision('In Review', '1999-01-01'), 'needs_review', true],
    ['rechazada', decision('Declined', '1999-01-01'), 'rejected', null],
    ['rechazada por ser menor', decision('Declined', '2010-01-01'), 'approved', false],
    [
      'con el documento de otro menor',
      decision('Declined', '2010-01-01', 'Declined'),
      'rejected',
      null,
    ],
    ['sin empezar', { status: 'Not Started' }, 'pending', null],
    ['a medias', { status: 'In Progress', id_verifications: null }, 'pending', null],
    ['caducada', { status: 'Expired' }, 'abandoned', null],
    ['dejada', { status: 'Abandoned' }, 'abandoned', null],
  ])('%s', async (_, body, status, isAdult) => {
    answers(body);
    expect(await verifier.result(SESSION)).toEqual({ status, isAdult });
  });

  test('para el equipo, solo las comprobaciones y ningún dato del documento', async () => {
    answers(decision('In Review', '1999-01-01', 'In Review', ['POSSIBLE_DUPLICATED_USER']));
    expect(await verifier.checks(SESSION)).toEqual({
      documentAuthentic: true,
      adult: true,
      faceMatch: 0.71,
      noDuplicates: false,
    });
  });

  test('si falla, en el registro no queda lo que contestó', async () => {
    answers({ detail: 'Marta Soler' }, 403);
    await expect(verifier.result(SESSION)).rejects.toMatchObject({ code: 'INTERNAL' });
    fetchMock.mockRejectedValueOnce(new TypeError('Marta Soler'));
    await expect(verifier.start('cuenta-1')).rejects.toMatchObject({ code: 'INTERNAL' });
    expect(logged.mock.calls).toEqual([
      ['Didit ha contestado 403'],
      ['Didit no responde: TypeError'],
    ]);
  });
});
