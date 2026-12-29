import {
  shopOrderNumber,
  type ModerationCase,
  type QueueStats,
  type StaffRole,
} from '@lumen/contracts';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import AccessLog from '@/app/(panel)/accesos/page';
import ServiceStatus from '@/app/(panel)/estado/page';
import Phases from '@/app/(panel)/fases/page';
import KeysPage from '@/app/(panel)/llaves/page';
import ModerationPage from '@/app/(panel)/moderacion/page';
import CasePage from '@/app/(panel)/moderacion/[id]/page';
import Summary, { QueueBadge } from '@/app/(panel)/page';
import StaffPage from '@/app/(panel)/personal/page';
import SupportCasePage from '@/app/(panel)/soporte/[id]/page';
import SupportPage from '@/app/(panel)/soporte/page';
import AccountPage from '@/app/(panel)/usuarios/[id]/page';
import Accounts from '@/app/(panel)/usuarios/page';
import Verification from '@/app/(panel)/verificacion/page';
import { IdleWarning, Shell, StaffSessionContext } from '@/components/Shell';
import { contentSecurityPolicy } from '@/lib/csp';
import { activity, insidePath } from '@/lib/session';
import { DONE, failure, mockApi } from './helpers';

/** El mismo id vale de persona, de caso y de lo que lleve la dirección en cada prueba. */
const ID = '0191e7a0-0000-7000-8000-00000000000a';
const ME = '0191e7a0-0000-7000-8000-0000000000b1';
const OTHER = '0191e7a0-0000-7000-8000-0000000000b2';
const NOW = new Date().toISOString();
const LATER = new Date(Date.now() + 3_600_000).toISOString();

jest.mock('@simplewebauthn/browser', () => ({
  startAuthentication: async () => ({ id: 'vieja' }),
  startRegistration: jest
    .fn(async () => ({ id: 'nueva' }))
    .mockRejectedValueOnce(new Error('cancelada')),
}));

const mockReplace = jest.fn();
const mockPush = jest.fn();
let mockQuery = '';
jest.mock('next/navigation', () => ({
  useParams: () => ({ id: '0191e7a0-0000-7000-8000-00000000000a' }),
  useRouter: () => ({ replace: mockReplace, push: mockPush }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(mockQuery),
}));

const item: ModerationCase = {
  id: ID,
  ref: 'M-1',
  origin: 'social',
  target: 'publicacion',
  reason: 'acoso',
  detection: 'usuario',
  urgent: true,
  status: 'abierto',
  reports: 2,
  accountId: ID,
  openedAt: NOW,
};
const detail = {
  case: item,
  evidence: { text: 'Te voy a encontrar', mediaIds: [], messages: [], told: [] },
  notices: [],
  reasons: [{ reason: 'acoso', reports: 2 }],
  decisions: [],
  appeals: [],
  mine: true,
  secondPerson: { needed: false, proposal: null as unknown },
  deciders: [],
  revision: 3,
  elsewhere: [] as { id: string; ref: string; action: string; joined: boolean }[],
  previous: { cases: 0, dismissed: 0, sameReporter: false },
  changedFrom: [] as string[],
};
const proposed = (id: string, decision: unknown = null) => ({
  needed: true,
  proposal: {
    id: OTHER,
    by: { id, name: 'Núria V.', role: 'moderacion' },
    decision,
    createdAt: NOW,
  },
});

beforeEach(() => {
  sessionStorage.clear();
  sessionStorage.setItem('lumen.staff', 'token-de-prueba');
  mockQuery = '';
  mockReplace.mockClear();
  mockPush.mockClear();
});

const as = (role: StaffRole, page: ReactNode) =>
  render(
    <StaffSessionContext.Provider
      value={{ member: { id: ME, name: 'Rosa F.', role }, expiresAt: LATER }}
    >
      {page}
    </StaffSessionContext.Provider>,
  );
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const click = (name: string) => fireEvent.click(button(name));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('decisión motivada (TRV-07, CUM-02)', () => {
  const decision = `POST admin/moderation/cases/${ID}/decision`;
  const open = async (over: Partial<ModerationCase> = {}, more = {}) => {
    const calls = mockApi({
      [`GET admin/moderation/cases/${ID}`]: { body: { ...detail, case: { ...item, ...over } } },
      [decision]: DONE,
      ...more,
    });
    as('moderacion', <CasePage />);
    await screen.findByText('Te voy a encontrar');
    return calls;
  };

  test('al llegar los datos el foco va al título, que dice qué caso es (LEG-05)', async () => {
    await open();
    expect(document.activeElement?.textContent).toBe('Caso M-1');
  });

  test('un caso que le toca a otra persona no enseña el formulario y ofrece el siguiente (REP-05)', async () => {
    mockApi({ [`GET admin/moderation/cases/${ID}`]: { body: { ...detail, mine: false } } });
    as('moderacion', <CasePage />);
    expect(await screen.findByText('Lo decide otra persona')).toBeTruthy();
    expect(screen.queryByText('Guardar decisión')).toBeNull();
    expect(button('Siguiente caso')).toBeTruthy();
  });

  test('sin acción o sin motivos suficientes no se envía, y el error está ligado al campo', async () => {
    const calls = await open();
    click('Guardar decisión');
    expect(screen.getByRole('alert').textContent).toBe('Elige qué decisión tomas.');
    click('Retirar contenido');
    type('Motivos que leerá la persona', 'corto');
    // Mientras se envía no se puede volver a pulsar: se espera a que acabe.
    await waitFor(() => expect(button('Guardar decisión').ariaDisabled).toBeFalsy());
    click('Guardar decisión');
    expect((await screen.findByRole('alert')).textContent).toMatch(/20 caracteres o más/);
    expect(screen.getByLabelText('Motivos que leerá la persona').ariaInvalid ?? 'true').toBe(
      'true',
    );
    expect(calls).toHaveLength(1);
  });

  test('un doble clic guarda una sola decisión, con la sesión del personal, y lo dice', async () => {
    const calls = await open();
    click('Retirar contenido');
    fireEvent.change(screen.getByLabelText('Fundamento'), { target: { value: 'ilegal' } });
    type('Motivos que leerá la persona', 'La publicación insulta y amenaza a otra persona.');
    click('Guardar decisión');
    click('Guardar decisión');
    expect(await screen.findByText('Decisión guardada.')).toBeTruthy();
    const sent = calls.filter((c) => c.route === decision);
    expect(sent).toMatchObject([
      {
        body: { action: 'retirar', ground: 'ilegal', seen: 3 },
        headers: { Authorization: 'Bearer token-de-prueba' },
      },
    ]);
  });

  test('si llega otra denuncia mientras se escribe, se recarga el caso y no se pierde nada (CAR-01)', async () => {
    const calls = await open(
      {},
      {
        [`GET admin/moderation/cases/${ID}`]: [
          { body: detail },
          { body: { ...detail, revision: 4, reasons: [{ reason: 'menor', reports: 3 }] } },
        ],
        [decision]: [{ status: 409, body: { error: { code: 'CONFLICT' } } }, DONE],
      },
    );
    click('Retirar contenido');
    type('Motivos que leerá la persona', 'La publicación insulta y amenaza a otra persona.');
    click('Guardar decisión');
    expect(await screen.findByText(/ha llegado otra denuncia o alguien/)).toBeTruthy();
    await waitFor(() => expect(calls).toHaveLength(3));
    click('Guardar decisión');
    expect(await screen.findByText('Decisión guardada.')).toBeTruthy();
    expect(calls.filter((c) => c.route === decision).map((c) => c.body)).toMatchObject([
      { seen: 3 },
      { seen: 4, statement: 'La publicación insulta y amenaza a otra persona.' },
    ]);
  });

  test('se ve qué otros casos mantienen una medida, con su enlace', async () => {
    mockApi({
      [`GET admin/moderation/cases/${ID}`]: {
        body: {
          ...detail,
          elsewhere: [
            { id: OTHER, ref: 'M-12', action: 'restringir', joined: false },
            { id: ME, ref: 'M-14', action: 'cerrar', joined: true },
          ],
          previous: { cases: 3, dismissed: 2, sameReporter: true },
        },
      },
    });
    as('moderacion', <CasePage />);
    const link = (await screen.findByText('M-12')) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe(`/moderacion/${OTHER}`);
    expect(screen.getByText('Hay 3 casos anteriores').parentElement?.textContent).toMatch(
      /2 sin infracción\. Denuncia otra vez la misma persona\./,
    );
    // La del caso que se unió a este sí se quita al decidir (REP9-01).
    expect(screen.getByText('También se decide aquí').parentElement?.textContent).toMatch(
      /M-14 \(Cerrar.*\)\. Si no repites la medida, se quita\./,
    );
  });

  test('la foto denunciada se pide con la sesión y solo cuando se quiere ver', async () => {
    const media = `GET admin/moderation/cases/${ID}/media/${OTHER}`;
    URL.createObjectURL = jest.fn(() => 'blob:foto');
    URL.revokeObjectURL = jest.fn();
    const calls = mockApi({
      [`GET admin/moderation/cases/${ID}`]: {
        body: { ...detail, evidence: { ...detail.evidence, mediaIds: [OTHER] } },
      },
      [media]: { body: { type: 'image/jpeg' } },
    });
    as('moderacion', <CasePage />);
    const open = await screen.findByText('Abrir archivo 1 de 1');
    expect(calls.some((c) => c.route === media)).toBe(false);
    fireEvent.click(open);
    const image = await screen.findByAltText('archivo 1 de 1');
    expect(image.getAttribute('src')).toBe('blob:foto');
    expect(calls.find((c) => c.route === media)?.headers).toMatchObject({
      Authorization: 'Bearer token-de-prueba',
    });
  });

  test('una nota de voz denunciada se puede escuchar (INT-01)', async () => {
    URL.createObjectURL = jest.fn(() => 'blob:voz');
    URL.revokeObjectURL = jest.fn();
    const recorded = [{ sentAt: '2026-12-20T10:00:00.000Z', text: 'Lo del me gusta' }];
    mockApi({
      [`GET admin/moderation/cases/${ID}`]: {
        body: { ...detail, evidence: { ...detail.evidence, mediaIds: [OTHER], recorded } },
      },
      [`GET admin/moderation/cases/${ID}/media/${OTHER}`]: { body: { type: 'audio/mp4' } },
    });
    as('moderacion', <CasePage />);
    fireEvent.click(await screen.findByText('Abrir archivo 1 de 1'));
    const player = await screen.findByLabelText('archivo 1 de 1');
    expect(player.tagName).toBe('AUDIO');
    // Lo que LUMEN guarda no va con el aviso de «no puede comprobarlos» (INT-04).
    expect(screen.getByText('Lo del me gusta')).toBeTruthy();
    expect(screen.queryByText(/LUMEN no puede comprobarlos/)).toBeNull();
  });

  test('se lee lo que se denunció aunque después lo hayan cambiado (REP9-04)', async () => {
    const said = 'Vive en la calle Mayor, 3';
    mockApi({
      [`GET admin/moderation/cases/${ID}`]: { body: { ...detail, changedFrom: [said] } },
    });
    as('moderacion', <CasePage />);
    expect(await screen.findByText(said)).toBeTruthy();
    expect(screen.getByText('Lo que dice ahora')).toBeTruthy();
  });

  test('con el servidor en otra versión, se dice qué hacer (SOL-01)', async () => {
    mockApi({
      [`GET admin/moderation/cases/${ID}`]: failure(426, 'APP_OUTDATED', 'Actualiza LUMEN.'),
    });
    as('moderacion', <CasePage />);
    expect(await screen.findByText(/versiones distintas. Recarga la página/)).toBeTruthy();
  });

  test('una cuenta no se retira: se restringe o, confirmándolo, se cierra', async () => {
    const calls = await open({ target: 'cuenta' });
    expect(button('Retirar contenido').disabled).toBe(true);
    click('Cerrar cuenta');
    type('Motivos que leerá la persona', 'Vende entradas falsas de forma reiterada.');
    click('Guardar decisión');
    expect(calls).toHaveLength(1);
    // El foco empieza en lo que no hace nada.
    expect(document.activeElement?.textContent).toBe('Cancelar');
    fireEvent.click(await screen.findByText('Cerrar la cuenta y sus sesiones'));
    await waitFor(() => expect(calls[1]).toMatchObject({ body: { action: 'cerrar' } }));
  });

  test('lo que cuenta quien denunció va aparte, y sin pruebas no se dice que se borraran (USO-20)', async () => {
    mockApi({
      [`GET admin/moderation/cases/${ID}`]: {
        body: {
          ...detail,
          case: { ...item, target: 'cuenta' },
          evidence: { text: null, mediaIds: [], messages: [], told: ['Usa mis fotos'] },
        },
      },
    });
    as('moderacion', <CasePage />);
    expect((await screen.findByText('Usa mis fotos')).closest('.quote')!.textContent).toMatch(
      /^Lo que cuenta quien denunció/,
    );
    expect(screen.getByText('Quien denunció no adjuntó pruebas.')).toBeTruthy();
  });

  test('un aviso sin contenido no ofrece medidas que no harían nada; se vincula y se abre su caso (USO-06)', async () => {
    const OTHER = '01900000-0000-7000-8000-000000000099';
    const content = `POST admin/moderation/cases/${ID}/content`;
    const calls = mockApi({
      [`GET admin/moderation/cases/${ID}`]: {
        body: {
          ...detail,
          case: { ...item, target: 'enlace', accountId: null },
          notices: [
            { ref: 'M-9', url: 'https://lumen.app/', explanation: 'Vende entradas falsas.' },
          ],
        },
      },
      [content]: { body: { id: OTHER } },
    });
    as('moderacion', <CasePage />);
    await screen.findByText('Vende entradas falsas.');
    for (const action of ['Retirar contenido', 'Avisar', 'Cerrar cuenta'])
      expect(button(action).disabled).toBe(true);
    expect(button('Sin infracción').disabled).toBe(false);
    type('Dirección en LUMEN', 'p/123');
    click('Vincular');
    expect((await screen.findByRole('alert')).textContent).toBe('Escribe la dirección completa.');
    type('Dirección en LUMEN', `https://lumen.app/p/${OTHER}`);
    click('Vincular');
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(`/moderacion/${OTHER}`));
    expect(calls.find((c) => c.route === content)).toMatchObject({
      body: { url: `https://lumen.app/p/${OTHER}` },
    });
  });

  test('si otra persona ya ha decidido, se explica', async () => {
    await open({}, { [decision]: failure(409, 'CONFLICT', 'Conflicto') });
    click('Avisar');
    type('Motivos que leerá la persona', 'La publicación insulta a otra persona.');
    click('Guardar decisión');
    expect((await screen.findByRole('alert')).textContent).toMatch(/alguien lo ha decidido/);
  });

  test('si la sesión caduca a medias, el texto sigue ahí al volver (PAN-05)', async () => {
    await open({}, { [decision]: failure(500, 'INTERNAL', 'Algo ha ido mal.') });
    const reason = 'La publicación insulta a otra persona.';
    click('Avisar');
    type('Motivos que leerá la persona', reason);
    click('Guardar decisión');
    await screen.findByText('Algo ha ido mal.');
    cleanup();
    await open();
    const box = () => screen.getByLabelText(/^Motivos/) as HTMLTextAreaElement;
    expect(box().value).toBe(reason);
    // También la decisión: sin ella, volver llevaría a firmar otra (VIS-05).
    expect(button('Avisar').getAttribute('aria-pressed')).toBe('true');
    // «Sin infracción» no le llega a nadie: no se dice que lo vaya a leer.
    click('Sin infracción');
    expect(screen.getByText('Motivos para el historial del equipo')).toBeTruthy();
    click('Guardar decisión');
    await screen.findByText('Decisión guardada.');
    expect(box().value).toBe('');
    expect(button('Sin infracción').getAttribute('aria-pressed')).toBe('false');
  });

  test('con un límite por hora se dice cuánto falta (CON-09)', async () => {
    const limited = { ...failure(429, 'RATE_LIMITED', 'Demasiados intentos.') };
    await open({}, { [decision]: { ...limited, headers: { 'Retry-After': '1500' } } });
    click('Avisar');
    type('Motivos que leerá la persona', 'La publicación insulta a otra persona.');
    click('Guardar decisión');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Demasiados intentos. Vuelve a probar dentro de 25 minutos.',
    );
  });

  test('un fallo del servidor da el código para buscarlo en el registro', async () => {
    const error = { code: 'INTERNAL', message: 'Algo ha ido mal.', requestId: '1a2b3c4d-0000' };
    await open({}, { [decision]: { status: 500, body: { error } } });
    click('Avisar');
    type('Motivos que leerá la persona', 'La publicación insulta a otra persona.');
    click('Guardar decisión');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Algo ha ido mal. Código: 1a2b3c4d.',
    );
  });

  test('si al reabrir ya había otro caso abierto de lo mismo, se va a él (CON-03)', async () => {
    await open(
      { status: 'resuelto' },
      { [`POST admin/moderation/cases/${ID}/reopen`]: { body: { id: OTHER } } },
    );
    click('Reabrir el caso');
    click('Devolver M-1 a la cola');
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(`/moderacion/${OTHER}`));
  });

  test('desde Reclamaciones, el siguiente es otra que se pueda resolver (VIS-08)', async () => {
    mockQuery = 'ver=reclamaciones';
    const third = '0191e7a0-0000-7000-8000-0000000000b3';
    const claim = (id: string, mine: boolean) => ({
      id,
      case: { ...item, id },
      createdAt: NOW,
      mine,
    });
    await open(
      { status: 'resuelto' },
      {
        'GET admin/moderation/appeals': {
          body: [claim(ID, true), claim(OTHER, false), claim(third, true)],
        },
      },
    );
    click('Siguiente caso');
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith(`/moderacion/${third}?ver=reclamaciones`),
    );
  });

  test('un caso cerrado que ya no se puede ver se reabre desde su ficha (PAN-01)', async () => {
    const reopen = `POST admin/moderation/cases/${ID}/reopen`;
    const calls = mockApi({
      [`GET admin/moderation/cases/${ID}`]: [
        failure(403, 'FORBIDDEN', 'No tienes permiso'),
        { body: detail },
      ],
      [reopen]: DONE,
    });
    as('moderacion', <CasePage />);
    fireEvent.click(await screen.findByText('Reabrir'));
    expect(await screen.findByText('Te voy a encontrar')).toBeTruthy();
    expect(calls[1]).toMatchObject({ route: reopen });
  });

  test('por su número se llega a cualquier caso, y tras uno cerrado, al siguiente', async () => {
    mockApi({
      'GET admin/moderation/cases': { body: { cases: [], total: 0, next: null } },
      'GET admin/moderation/cases/closings': { body: [] },
      'GET admin/moderation/cases/numbered?n=12': { body: { id: OTHER } },
      'GET admin/moderation/cases/numbered?n=99': failure(404, 'NOT_FOUND', 'No encontrado'),
    });
    render(<ModerationPage />);
    const find = (text: string) => {
      const box = screen.getByRole('searchbox');
      fireEvent.change(box, { target: { value: text } });
      fireEvent.submit(box);
    };
    find('m-12');
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(`/moderacion/${OTHER}`));
    find('99');
    expect(await screen.findByText('No hay ningún caso M-99.')).toBeTruthy();

    cleanup();
    mockQuery = 'ver=social';
    mockApi({
      [`GET admin/moderation/cases/${ID}`]: {
        body: { ...detail, case: { ...item, status: 'resuelto' } },
      },
      'GET admin/moderation/cases?origin=social': {
        body: {
          // El primero lo decidió esta misma persona y se revocó: lo lleva otra (VER-04).
          cases: [
            { ...item, id: ME, mine: false },
            { ...item, id: OTHER, mine: true },
          ],
          total: 2,
          next: null,
        },
      },
    });
    as('moderacion', <CasePage />);
    fireEvent.click(await screen.findByText('Siguiente caso'));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(`/moderacion/${OTHER}?ver=social`));
  });

  test.each([
    [ME, false],
    [OTHER, true],
  ])('la reclamación la resuelve otra persona (USO-05)', async (staffId, canResolve) => {
    mockApi({
      [`GET admin/moderation/cases/${ID}`]: {
        body: {
          ...detail,
          case: { ...item, status: 'resuelto' },
          decisions: [
            {
              id: ID,
              staffId,
              action: 'retirar',
              ground: 'condiciones',
              statement: 'Insulta a otra persona.',
              automatedDetection: false,
              decidedAt: NOW,
              appealUntil: LATER,
            },
          ],
          appeals: [
            {
              id: ID,
              caseId: ID,
              decisionId: ID,
              by: 'afectada',
              text: 'No insulté a nadie.',
              status: 'abierta',
              resolution: null,
              createdAt: NOW,
            },
          ],
        },
      },
    });
    as('moderacion', <CasePage />);
    await screen.findByText('No insulté a nadie.');
    expect(screen.queryByText('Dar la razón a quien reclama') !== null).toBe(canResolve);
    expect(screen.queryByText('La tiene que resolver otra persona') !== null).toBe(!canResolve);
    expect(screen.queryByText('Reabrir el caso')).toBeNull();
  });

  test('la cola dice cuántos hay de verdad y no enseña los de otro filtro si falla', async () => {
    mockApi({
      'GET admin/moderation/cases': { body: { cases: [item], total: 131, next: '1.0.5' } },
      // Uno de la primera página se ha vuelto urgente y sale también en la segunda.
      'GET admin/moderation/cases?after=1.0.5': {
        body: { cases: [item, { ...item, id: OTHER, ref: 'M-2' }], total: 2, next: null },
      },
      'GET admin/moderation/cases/closings': { body: [{ ...item, id: ME, ref: 'M-3' }] },
      'GET admin/moderation/cases?origin=citas': failure(500, 'INTERNAL', 'Algo ha ido mal.'),
      'GET admin/moderation/appeals': {
        body: [{ id: ID, case: item, createdAt: NOW, mine: true }],
      },
    });
    const { rerender } = render(<ModerationPage />);
    const filter = (name: string, key: string) => {
      click(name);
      expect(mockReplace).toHaveBeenLastCalledWith(`/moderacion?ver=${key}`);
      mockQuery = `ver=${key}`;
      rerender(<ModerationPage />);
    };
    expect(await screen.findByText('1 de 131 abiertos')).toBeTruthy();
    click('Ver más');
    expect(await screen.findByText('2 abiertos')).toBeTruthy();
    expect(screen.queryByText('Ver más')).toBeNull();
    expect(screen.getAllByText(/M-1/)).toHaveLength(1);
    // Los que esperan a una segunda persona, con su título (VIS-11).
    const held = screen.getByRole('region', { name: 'Cierres por aprobar' });
    expect(within(held).getByText(/M-3/)).toBeTruthy();
    filter('Citas', 'citas');
    expect((await screen.findByRole('alert')).textContent).toContain('Algo ha ido mal.');
    expect(screen.queryByText(/M-1/)).toBeNull();
    // La pestaña dice cuántas esperan, sin tener que abrirla (JOR-05).
    filter('Reclamaciones (1)', 'reclamaciones');
    expect(await screen.findByText(/M-1/)).toBeTruthy();
  });
});

describe('ficha de usuario con acceso temporal (SEC-21)', () => {
  const account = {
    id: ID,
    username: 'adrianr',
    status: 'activa',
    verification: 'approved',
    createdAt: NOW,
    reports: 1,
  };

  test('sin acceso pide un caso, el que traía la dirección, y una justificación', async () => {
    mockQuery = 'caso=S-30';
    const calls = mockApi({
      [`GET admin/people/accounts/${ID}`]: [
        failure(403, 'FORBIDDEN', 'No tienes permiso para hacer esto.'),
        {
          body: {
            account,
            events: [
              {
                at: NOW,
                kind: 'denuncia',
                origin: 'social',
                caseRef: 'M-1',
                detail: 'suplantacion',
                by: [],
              },
              {
                at: NOW,
                kind: 'verificacion',
                origin: 'nucleo',
                caseRef: null,
                detail: 'rejected',
                by: [],
              },
            ],
            openCases: [item],
            contact: null,
          },
        },
      ],
      'POST admin/people/access': { body: { status: 'activo' } },
      [`POST admin/people/accounts/${ID}/sessions/close`]: { status: 204 },
    });
    as('soporte', <AccountPage />);
    await screen.findByLabelText('Por qué lo necesitas');
    type('Por qué lo necesitas', 'Reviso la denuncia por acoso de este caso.');
    click('Pedir acceso');
    expect(await screen.findByText('@adrianr')).toBeTruthy();
    expect(calls[1]).toMatchObject({ body: { accountId: ID, scope: 'caso', caseRef: 'S-30' } });
    // Textos y no códigos; y decidir solo lo ve quien modera.
    expect(screen.getByText('Suplantación')).toBeTruthy();
    expect(screen.getByText('Rechazada')).toBeTruthy();
    expect(screen.getByText(/1 denuncia$/)).toBeTruthy();
    expect(screen.queryByText('Decidir')).toBeNull();
    // Una cuenta robada: se confirma antes de cerrar nada (MED-11).
    click('Cerrar todas las sesiones');
    click('Sí, cerrar todas');
    expect(await screen.findByText('Sesiones cerradas en todos sus dispositivos.')).toBeTruthy();
  });

  test('lo que se pidió se ve hasta que se aprueba, y entonces se abre solo (JOR-03)', async () => {
    const asked = (status: string) => ({
      body: {
        pending: [],
        mine: [{ accountId: ID, scope: 'contacto', status, createdAt: NOW }],
      },
    });
    const body = { account, events: [], openCases: [], contact: null as unknown };
    mockApi({
      [`GET admin/people/accounts/${ID}`]: [
        { body },
        { body: { ...body, contact: { phone: '+34600000000', email: null } } },
      ],
      'GET admin/people/access': [asked('rechazado'), asked('pendiente'), asked('activo')],
      'POST admin/people/access': { body: { status: 'pendiente' } },
    });
    as('soporte', <AccountPage />);
    expect(await screen.findByText(/Te rechazaron el acceso/)).toBeTruthy();
    click('Pedir teléfono y correo');
    type('Caso', 'S-30');
    type('Por qué lo necesitas', 'Hay que llamarle por el caso S-30.');
    click('Pedir aprobación');
    expect(await screen.findByText(/Falta que lo apruebe/)).toBeTruthy();
    click('Comprobar ahora');
    expect(await screen.findByText('Teléfono: +34600000000')).toBeTruthy();
  });

  test('buscar pregunta una vez, al enviar (INT-14)', async () => {
    const calls = mockApi({
      'GET admin/people/accounts?q=&filter=todos': { body: [account] },
      'GET admin/people/accounts?q=%40nadie&filter=todos': { body: [] },
    });
    const { rerender } = render(<Accounts />);
    await screen.findByText('@adrianr');
    const box = screen.getByRole('searchbox');
    for (const value of ['@', '@na', '@nadie']) fireEvent.change(box, { target: { value } });
    fireEvent.submit(box);
    // Queda en la dirección, para volver de una ficha a la misma lista (VIS-12).
    mockQuery = 'q=%40nadie&filter=todos';
    expect(mockReplace).toHaveBeenCalledWith(`/usuarios?${mockQuery}`);
    rerender(<Accounts />);
    expect(await screen.findByText('No hay nadie que coincida.')).toBeTruthy();
    expect(calls).toHaveLength(2);
  });
});

describe('colas y cabeceras', () => {
  const queue = (oldestMinutes: number | null, available = true): QueueStats => ({
    queue: 'kyc',
    pending: 3,
    oldestMinutes,
    targetMinutes: 30,
    available,
  });

  test('el estado de cada cola sale de su objetivo de respuesta', () => {
    const label = (q: QueueStats) => render(<QueueBadge queue={q} />).container.textContent;
    expect(label(queue(10))).toBe('En plazo');
    expect(label(queue(20))).toBe('Cerca del límite');
    expect(label(queue(45))).toBe('Fuera de plazo');
    expect(label(queue(null, false))).toBe('No disponible aún');
  });

  test('la CSP solo permite scripts con el nonce de la respuesta', () => {
    const csp = contentSecurityPolicy('abc');
    expect(csp).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).not.toContain('unsafe-eval');
  });
});

describe('cola de soporte (TRV-08)', () => {
  const supportCase = {
    id: ID,
    ref: 'S-1',
    topic: 'nucleo',
    subject: 'No me llega el código',
    status: 'abierto',
    awaiting: 'equipo',
    waitingSince: NOW,
    openedAt: NOW,
    updatedAt: NOW,
    accountId: ID,
    username: 'martasoler',
    waitingMinutes: 12,
  };
  const messages = [
    { id: ID, from: 'persona', staffName: null, text: 'Lo he pedido tres veces.', sentAt: NOW },
  ];
  const thread = `GET admin/support/cases/${ID}`;
  const reply = `POST admin/support/cases/${ID}/messages`;

  test('contesta diciendo hasta dónde ha leído, y lo confirma', async () => {
    const calls = mockApi({
      [thread]: {
        body: {
          case: supportCase,
          messages,
          email: null,
          plus: null,
          dating: null,
          datingFailed: false,
        },
      },
      [reply]: DONE,
    });
    render(<SupportCasePage />);
    expect(await screen.findByText('Lo he pedido tres veces.')).toBeTruthy();
    expect(screen.getByText('No pidas ni aceptes códigos')).toBeTruthy();
    expect(screen.getByText('@martasoler')).toBeTruthy();
    type('Respuesta', 'Te lo reenvío ahora.');
    click('Responder');
    expect((await screen.findByRole('status')).textContent).toBe('Respuesta enviada.');
    expect(calls[1]).toMatchObject({
      route: reply,
      body: { text: 'Te lo reenvío ahora.', seenAt: NOW },
    });
    expect((screen.getByLabelText('Respuesta') as HTMLTextAreaElement).value).toBe('');
  });

  test('enseña su plan de Citas y levanta una retirada heredada tras confirmarlo (INT-05)', async () => {
    const lift = `POST admin/support/cases/${ID}/dating-removal/lift`;
    const dating = {
      plan: { plan: 'plus', since: NOW, leftAt: LATER },
      inheritedUntil: LATER,
    };
    const calls = mockApi({
      [thread]: {
        body: { case: supportCase, messages, email: null, plus: null, dating, datingFailed: false },
      },
      [lift]: DONE,
    });
    render(<SupportCasePage />);
    expect(await screen.findByText(/^Plan Plus desde el .* lo dejó el/)).toBeTruthy();
    click('Dejarle entrar en Citas');
    expect(calls.some((c) => c.route === lift)).toBe(false);
    click('Levantar la retirada que venía de su cuenta anterior');
    expect((await screen.findByRole('status')).textContent).toBe(
      'Hecho: ya puede entrar en Citas.',
    );
    expect(calls.some((c) => c.route === lift)).toBe(true);
  });

  test('si Citas no se puede leer, el caso se abre y lo dice (AVI-06)', async () => {
    const body = { case: supportCase, messages, email: null, plus: null, dating: null };
    mockApi({ [thread]: { body: { ...body, datingFailed: true } } });
    render(<SupportCasePage />);
    expect(await screen.findByText('No se puede leer Citas ahora')).toBeTruthy();
    expect(screen.getByText('Lo he pedido tres veces.')).toBeTruthy();
  });

  test('si la persona ha escrito mientras tanto, lo enseña y conserva el borrador (DAT-07)', async () => {
    const newer = { ...messages[0], id: OTHER, text: 'Me han robado la cuenta.' };
    mockApi({
      [thread]: [
        {
          body: {
            case: supportCase,
            messages,
            email: null,
            plus: null,
            dating: null,
            datingFailed: false,
          },
        },
        {
          body: {
            case: { ...supportCase, updatedAt: LATER },
            messages: [...messages, newer],
            email: null,
            plus: null,
            dating: null,
            datingFailed: false,
          },
        },
      ],
      [reply]: failure(409, 'CONFLICT', 'Conflicto'),
    });
    render(<SupportCasePage />);
    await screen.findByText('Lo he pedido tres veces.');
    type('Respuesta', 'Te lo reenvío ahora.');
    click('Responder');
    expect(await screen.findByText('Me han robado la cuenta.')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/Lee lo nuevo/);
    expect((screen.getByLabelText('Respuesta') as HTMLTextAreaElement).value).toBe(
      'Te lo reenvío ahora.',
    );
  });

  test('enseña el Plus de quien escribe, y lo de quien no tiene cuenta se puede borrar', async () => {
    const plus = { tier: 'plus', trial: false, startedAt: NOW, endsAt: null };
    mockApi({ [thread]: { body: { case: supportCase, messages, email: null, plus } } });
    const page = render(<SupportCasePage />);
    expect(await screen.findByRole('region', { name: 'LUMEN Plus' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Borrar el caso' })).toBeNull();
    page.unmount();

    const unknown = { ...supportCase, accountId: null, username: null };
    const calls = mockApi({
      [thread]: {
        body: {
          case: unknown,
          messages,
          email: 'marta@example.test',
          plus: null,
          dating: null,
          datingFailed: false,
        },
      },
      [`DELETE admin/support/cases/${ID}`]: DONE,
    });
    render(<SupportCasePage />);
    await screen.findByText('Escribió sin entrar en su cuenta');
    click('Dar por resuelto');
    expect(screen.getByRole('group', { name: /sin contestar: no se le avisa/ })).toBeTruthy();
    click('Borrar el caso');
    click('Borrar S-1 y sus mensajes para siempre');
    await waitFor(() => expect(calls.at(-1)?.route).toBe(`DELETE admin/support/cases/${ID}`));
  });

  /** Un pedido con algo de menos que el restaurante no contestó. */
  const ORDER_CLAIM = {
    orderId: ID,
    restaurantName: 'Can Segre',
    items: [{ name: 'Arroz de montaña', quantity: 2 }],
    totalCents: 3090,
    refundCents: 1545,
    reason: 'falta-algo',
    text: 'No vino nadie.',
    createdAt: NOW,
    username: 'marta',
    orderedMode: 'domicilio',
    orderedAt: NOW,
    rejectedAt: null,
    venueAnswer: 'Salió completo de cocina.',
    customerHistory: { orders: 6, claims: 4 },
    venueHistory: { orders: 80, claims: 1 },
  };

  test('un pedido que no llegó: devolverlo se confirma con el importe a la vista (SEG-28)', async () => {
    const calls = mockApi({
      'GET admin/support/order-claims': [{ body: [ORDER_CLAIM] }, { body: [] }],
      'GET admin/support/shop-disputes': { body: [] },
      'GET admin/support/cases': { body: { cases: [supportCase], total: 1 } },
      [`POST admin/support/order-claims/${ID}`]: DONE,
    });
    render(<SupportPage />);
    fireEvent.click(await screen.findByText('Incidencias de pedidos (1)'));
    expect(await screen.findByText('Can Segre')).toBeTruthy();
    expect(screen.getByText('@marta')).toBeTruthy();
    expect(screen.getByText(/No contestó a tiempo/)).toBeTruthy();
    expect(screen.getByText(/Salió completo de cocina/)).toBeTruthy();
    expect(screen.getByText('4 de 6 pedidos con incidencia en 90 días')).toBeTruthy();
    // Sin un motivo que se pueda leer no se deniega (JOR-04).
    click('No devolver: @marta, Can Segre');
    click('Denegar la devolución');
    expect((await screen.findByRole('alert')).textContent).toMatch(/explícalo/);
    click('Cancelar');
    expect(screen.getByText(/2 × Arroz de montaña/)).toBeTruthy();
    expect(screen.getByText(/15,45.*de.*30,90/)).toBeTruthy();
    expect(screen.getByText('Falta algo')).toBeTruthy();
    click('Devolver: @marta, Can Segre');
    expect(calls).toHaveLength(3);
    fireEvent.click(await screen.findByText(/Devolver 15,45/));
    // La fila desaparece y el foco pasa al resultado, no al principio de la página.
    const result = await screen.findByText('Dinero devuelto.');
    await waitFor(() => expect(screen.queryByText('Can Segre')).toBeNull());
    expect(document.activeElement).toBe(result.parentElement);
    expect(calls[3]).toMatchObject({ body: { refund: true } });
  });

  test('de un pedido con incidencia se puede devolver solo una parte, diciendo por qué', async () => {
    const calls = mockApi({
      'GET admin/support/order-claims': [{ body: [ORDER_CLAIM] }, { body: [] }],
      'GET admin/support/shop-disputes': { body: [] },
      'GET admin/support/cases': { body: { cases: [], total: 0 } },
      [`POST admin/support/order-claims/${ID}`]: DONE,
    });
    render(<SupportPage />);
    fireEvent.click(await screen.findByText('Incidencias de pedidos (1)'));
    fireEvent.click(await screen.findByLabelText('Devolver una parte: @marta, Can Segre'));
    const answer = 'Solo faltaba el postre.';
    fireEvent.change(screen.getByLabelText(/Por qué no se devuelve todo/), {
      target: { value: answer },
    });
    const amount = screen.getByLabelText('Importe en euros');
    // Lo reclamado entero ya tiene su botón.
    for (const value of ['15,45', 'cinco']) {
      fireEvent.change(amount, { target: { value } });
      click('Devolver una parte');
      expect((await screen.findByRole('alert')).textContent).toMatch(/menor que 15,45/);
    }
    fireEvent.change(amount, { target: { value: '4,5' } });
    click('Devolver una parte');
    expect(await screen.findByText('Devuelta una parte.')).toBeTruthy();
    expect(calls.at(-2)).toMatchObject({ body: { refund: true, answer, amountCents: 450 } });
  });

  test('un desacuerdo de la Tienda enseña las dos versiones y se decide (TIE-06)', async () => {
    const dispute = {
      orderId: ID,
      status: 'incidencia',
      shopName: 'Taller Nou',
      ...{ buyer: 'marta', seller: null },
      items: [{ name: 'Taza de gres', quantity: 1 }],
      totalCents: 2150,
      kind: 'incidencia',
      buyerText: 'No está en el buzón.',
      buyerPhotoIds: [OTHER],
      shopText: 'Consta como entregado.',
      tracking: 'AB123',
      returnTracking: '',
      customerHistory: { orders: 6, claims: 4 },
      shopHistory: { orders: 80, claims: 1 },
      ...{ createdAt: NOW, shippedAt: NOW, deliveredAt: null, claimedAt: NOW, disputedAt: NOW },
      ...{ returnAskedAt: null, returnSentAt: null, decidedAt: null, decisionText: '' },
      ...{ deliveryAssumed: false, canReview: false, canReopen: false },
    };
    const number = shopOrderNumber(ID);
    const decide = `POST admin/support/shop-disputes/${ID}`;
    const calls = mockApi({
      'GET admin/support/order-claims': { body: [] },
      'GET admin/support/cases': { body: { cases: [], total: 0 } },
      'GET admin/support/shop-disputes': [{ body: [dispute] }, { body: [] }],
      [`GET admin/support/shop-orders?n=${number.toLowerCase()}`]: {
        body: [{ ...dispute, canReview: true }],
      },
      [`POST admin/support/shop-orders/${ID}/review`]: DONE,
      [decide]: DONE,
    });
    render(<SupportPage />);
    fireEvent.click(await screen.findByText('Desacuerdos de la Tienda (1)'));
    expect(screen.getByText('No está en el buzón.')).toBeTruthy();
    expect(screen.getByText('Abrir foto 1 de 1')).toBeTruthy();
    expect(screen.getByText('Consta como entregado.')).toBeTruthy();
    expect(screen.getByText('4 de 6 pedidos con incidencia en 90 días')).toBeTruthy();
    expect(screen.getByText('@marta')).toBeTruthy();
    expect(screen.getByText(/^Enviado:/)).toBeTruthy();
    // Lo escrito para una salida no se cuela en la contraria (R4A-04).
    click(`Devolver el dinero: Taller Nou, ${number}`);
    fireEvent.change(screen.getByLabelText(/Por qué se decide así/), {
      target: { value: 'Te devolvemos el dinero.' },
    });
    click(`Dar la razón a la tienda: Taller Nou, ${number}`);
    expect(screen.getByLabelText<HTMLTextAreaElement>(/Por qué se decide así/).value).toBe('');
    // Quien compró lee por qué: sin explicarlo no se decide.
    click('Dar la razón a la tienda');
    expect((await screen.findByRole('alert')).textContent).toMatch(/explícalo/);
    expect(calls.some((call) => call.route === decide)).toBe(false);
    fireEvent.change(screen.getByLabelText(/Por qué se decide así/), {
      target: { value: 'El transportista lo entregó.' },
    });
    click('Dar la razón a la tienda');
    expect(await screen.findByText('Decidido a favor de la tienda.')).toBeTruthy();
    expect(calls.find((call) => call.route === decide)).toMatchObject({
      body: { refund: false, answer: 'El transportista lo entregó.' },
    });
    // Quien escribe a soporte da el número que ve en su app (R3A-07).
    expect(screen.queryByText(number)).toBeNull();
    fireEvent.change(screen.getByLabelText('Número de pedido de la Tienda'), {
      target: { value: number },
    });
    fireEvent.submit(screen.getByLabelText('Número de pedido de la Tienda').closest('form')!);
    expect(await screen.findByText(number)).toBeTruthy();
    // Mandó de vuelta el producto sin decirlo: pasa a revisión (R4A-02).
    click(`Pasar a revisión: Taller Nou, ${number}`);
    fireEvent.click(await screen.findByText(/Consta que lo mandó/));
    expect(await screen.findByText('En revisión: decídelo abajo.')).toBeTruthy();
  });

  test('desde el caso de ayuda se llega al pedido del que habla (R4A-18)', async () => {
    mockQuery = 'pedido=0A1B2C3D';
    mockApi({
      'GET admin/support/order-claims': { body: [] },
      'GET admin/support/shop-disputes': { body: [] },
      'GET admin/support/shop-orders?n=0a1b2c3d': { body: [] },
    });
    render(<SupportPage />);
    expect(await screen.findByText('No hay ningún pedido con ese número.')).toBeTruthy();
    mockQuery = '';
  });
});

describe('pilares en pausa (D-184)', () => {
  const status = (paused: unknown) => ({
    body: [
      { pillar: 'banco', compiled: true, paused },
      { pillar: 'tienda', compiled: false, paused: null },
    ],
  });

  test('parar un pilar pide el motivo y se confirma; quien no puede solo lo ve', async () => {
    const calls = mockApi({
      'GET admin/platform/pillars': [
        status(null),
        status({ by: 'Rosa F.', reason: 'Pagos dobles', since: NOW }),
      ],
      'POST admin/platform/pillars/banco/pause': DONE,
    });
    as('seguridad', <Phases />);
    fireEvent.click(await screen.findByText('Poner en pausa'));
    // Al cancelar, el foco vuelve al botón; sin motivo, se dice qué falta.
    click('Cancelar');
    expect(document.activeElement?.textContent).toBe('Poner en pausa');
    click('Poner en pausa Banco');
    click('Parar Banco para todo el mundo');
    expect(await screen.findByText('Di qué pasa, en unas palabras.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Por qué se para Banco'), {
      target: { value: 'Pagos dobles' },
    });
    click('Parar Banco para todo el mundo');
    expect(await screen.findByText('Reanudar')).toBeTruthy();
    expect(calls.find((call) => call.body)).toMatchObject({ body: { reason: 'Pagos dobles' } });
    cleanup();
    mockApi({ 'GET admin/platform/pillars': status(null) });
    as('soporte', <Phases />);
    expect(await screen.findByText('Activa')).toBeTruthy();
    expect(screen.queryByText('Poner en pausa')).toBeNull();
  });
});

describe('verificación de identidad (INT-01)', () => {
  const review = (n: number, adult = true) => ({
    sessionId: `sesion-00000${n}`,
    accountId: ID,
    username: `persona_${n}`,
    checks: { documentAuthentic: true, adult, faceMatch: 0.71, noDuplicates: true },
    createdAt: NOW,
    secondPerson: { needed: false, proposal: null as unknown },
  });

  test('con doble control se propone, y lo confirma otra persona (SEG-56)', async () => {
    const route = 'people/kyc/sesion-000001';
    const calls = mockApi({
      'GET admin/people/kyc': [
        { body: [{ ...review(1), secondPerson: { needed: true, proposal: null } }] },
        { body: [{ ...review(1), secondPerson: proposed(OTHER) }] },
        { body: [] },
      ],
      [`POST admin/${route}`]: DONE,
      [`POST admin/${route}/proposal`]: DONE,
    });
    as('verificacion', <Verification />);
    fireEvent.click(await screen.findByText('Revisar'));
    fireEvent.click(await screen.findByText('Aprobar'));
    fireEvent.click(await screen.findByText('Aprobar a @persona_1'));
    expect(await screen.findByText(/Aprobación propuesta/)).toBeTruthy();
    expect(await screen.findByText(/Lo propone Núria V./)).toBeTruthy();
    click('Aprobar la propuesta');
    fireEvent.click(await screen.findByText('Aprobar a @persona_1'));
    expect(await screen.findByText('Propuesta aprobada.')).toBeTruthy();
    expect(calls.at(-2)).toMatchObject({ body: { id: OTHER, approve: true } });
  });

  test('nadie está elegido de entrada, se dice a quién se aprueba y no se pasa a la siguiente', async () => {
    const calls = mockApi({
      'GET admin/people/kyc': [{ body: [review(1), review(2)] }, { body: [review(1)] }],
      'POST admin/people/kyc/sesion-000002': DONE,
    });
    render(<Verification />);
    await screen.findByText('@persona_2');
    expect(screen.queryByText('Aprobar')).toBeNull();
    click('Revisar a @persona_2');
    expect(await screen.findByText(/Revisión de @persona_2 · K-000002/)).toBeTruthy();
    click('Aprobar');
    fireEvent.click(await screen.findByText('Aprobar a @persona_2'));
    expect(await screen.findByText('Verificación de @persona_2 aprobada.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Aprobar')).toBeNull());
    expect(calls.filter((c) => c.route.startsWith('POST'))).toHaveLength(1);
  });

  test('a un menor no se le puede aprobar', async () => {
    mockApi({ 'GET admin/people/kyc': { body: [review(1, false)] } });
    render(<Verification />);
    fireEvent.click(await screen.findByText('Revisar'));
    expect(((await screen.findByText('Aprobar')) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('personal del panel (SEG-52)', () => {
  test('lista el personal, aprueba la invitación de otra persona y da de baja', async () => {
    const member = (id: string, name: string, role: string) => ({
      id,
      name,
      role,
      active: true,
      since: NOW,
      ownAccount: false,
    });
    const invite = {
      id: ID,
      name: 'Ana P.',
      role: 'operaciones',
      invitedBy: 'Marc T.',
      expiresAt: LATER,
      approved: false,
      canApprove: true,
    };
    const members = [member(ME, 'Rosa F.', 'seguridad'), member(OTHER, 'Núria V.', 'moderacion')];
    const [rosa, nuria] = members;
    const team = { body: { members, invites: [invite] } };
    const calls = mockApi({
      'GET admin/staff': [
        team,
        team,
        { body: { members: [rosa, { ...nuria, active: false }], invites: [] } },
      ],
      [`POST admin/invites/${ID}/approve`]: DONE,
      [`POST admin/staff/${OTHER}/disable`]: DONE,
      [`POST admin/staff/${ME}/account`]: DONE,
    });
    as('seguridad', <StaffPage />);
    expect(await screen.findByText('Núria V.')).toBeTruthy();
    expect(screen.getByText('Tú')).toBeTruthy();
    expect(screen.getByText('Solo hay una persona de Seguridad')).toBeTruthy();
    click('Aprobar: Ana P.');
    expect(await screen.findByText('Invitación de Ana P. aprobada.')).toBeTruthy();
    // Dar de baja a quien está elegido para apuntar su cuenta no se la apunta después a esa persona.
    type('Persona', OTHER);
    click('Dar de baja: Núria V.');
    fireEvent.click(await screen.findByText('Dar de baja a Núria V.'));
    expect(await screen.findByText('Núria V. ya no puede entrar en el panel.')).toBeTruthy();
    type('Nombre de usuario', '@RosaF');
    click('Apuntar');
    expect(await screen.findByText('Cuenta de Rosa F. apuntada.')).toBeTruthy();
    const sent = calls.filter((c) => c.route.startsWith('POST'));
    expect(sent).toHaveLength(3);
    expect(sent[2]).toMatchObject({ body: { username: 'rosaf' } });
  });

  test('quien propuso un cierre solo puede retirarlo (SEG-56)', async () => {
    const statement = 'Suplanta a otra persona con sus fotos.';
    const secondPerson = proposed(ME, { action: 'cerrar', ground: 'condiciones', statement });
    const calls = mockApi({
      [`GET admin/moderation/cases/${ID}`]: [
        { body: { ...detail, secondPerson } },
        { body: detail },
      ],
      [`POST admin/moderation/cases/${ID}/proposal`]: DONE,
    });
    as('moderacion', <CasePage />);
    expect(await screen.findByText(statement)).toBeTruthy();
    expect(screen.queryByText('Aprobar la propuesta')).toBeNull();
    expect(screen.queryByText('Guardar decisión')).toBeNull();
    click('Retirar la propuesta');
    expect(await screen.findByText('Guardar decisión')).toBeTruthy();
    expect(calls[1]).toMatchObject({ body: { id: OTHER, approve: false, seen: 3 } });
  });

  test('antes de aprobar un acceso se ve de quién son los datos y qué se abre (INT-11)', async () => {
    const audit = (seqs: number[], next: number | null) => ({
      body: {
        entries: seqs.map((seq) => ({
          seq,
          at: NOW,
          staff: null,
          action: `Acción ${seq}`,
          subject: null,
          caseRef: null,
          approvedBy: null,
        })),
        next,
        intact: true,
      },
    });
    mockApi({
      'GET admin/people/access': {
        body: {
          pending: [
            {
              id: ID,
              staff: { id: OTHER, name: 'Núria V.', role: 'moderacion' },
              accountId: ID,
              username: 'laiagiro',
              scope: 'contacto',
              caseRef: 'M-7',
              justification: 'Hay que llamarla por el robo.',
              status: 'pendiente',
              approvedBy: null,
              expiresAt: null,
              createdAt: NOW,
            },
          ],
          mine: [],
        },
      },
      'GET admin/platform/audit?days=7': audit([9], 9),
      'GET admin/platform/audit?days=7&before=9': audit([8], null),
    });
    as('seguridad', <AccessLog />);
    const pending = within(await screen.findByRole('region', { name: 'Accesos por aprobar' }));
    expect(pending.getByText('@laiagiro')).toBeTruthy();
    expect(pending.getByText('Teléfono y correo')).toBeTruthy();
    fireEvent.click(await screen.findByText('Ver anteriores'));
    expect(await screen.findByText('Acción 8')).toBeTruthy();
    expect(screen.queryByText('Ver anteriores')).toBeNull();
  });
});

describe('sesión y estado (INT-06, INT-12)', () => {
  test('sin red no se expulsa a nadie: se dice y se puede reintentar', async () => {
    global.fetch = jest.fn(() => Promise.reject(new TypeError('Failed to fetch')));
    render(<Shell>contenido</Shell>);
    expect((await screen.findByRole('alert')).textContent).toContain('No hay conexión');
    expect(mockReplace).not.toHaveBeenCalled();
    mockApi({
      'GET admin/session': {
        body: { member: { id: ME, name: 'Rosa F.', role: 'seguridad' }, expiresAt: LATER },
      },
    });
    click('Reintentar');
    expect(await screen.findByText('contenido')).toBeTruthy();
    expect(screen.queryByText('Moderación')).toBeNull();
  });

  test.each([
    ['/moderacion/1?ver=social', '/moderacion/1?ver=social'],
    ['//otra.example/x', '/'],
    ['https://otra.example/x', '/'],
    ['javascript:alert(1)', '/'],
    [null, '/'],
  ])('tras entrar se vuelve solo a páginas del panel: %s', (asked, path) => {
    expect(insidePath(asked)).toBe(path);
  });

  test('un servidor que contesta con un fallo no sale como «Funcionando»', async () => {
    mockApi({ 'GET health': failure(503, 'INTERNAL', 'Algo ha ido mal.') });
    as('soporte', <ServiceStatus />);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('Funcionando')).toBeNull();
  });

  test('con una tarea que falla no dice «Funcionando», y la nombra (VIG-01)', async () => {
    const outcome = (name: string, failing: boolean) => ({
      name,
      okAt: failing ? null : NOW,
      failedAt: failing ? NOW : null,
      failing,
      ms: name === 'email' ? null : 1_240,
    });
    const health = { status: 'ok', version: 'abc1234', pillars: [] };
    const status = (failing: boolean) => ({
      body: {
        version: 'abc1234',
        startedAt: NOW,
        databases: [{ name: 'lumen_social', bytes: 9_437_184 }],
        databaseLimit: 94_371_840,
        tasks: [outcome('pagos programados', failing)],
        messages: [outcome('email', false)],
        crashes: failing
          ? [
              {
                ...{ day: '2026-12-29', kind: 'TypeError', screen: 'mensajes/[id]', fatal: true },
                ...{ platform: 'ios', contract: 1, frames: ['pintar main.jsbundle:1:2'], count: 3 },
              },
            ]
          : [],
      },
    });
    mockApi({
      'GET health': { body: health },
      'GET health/ready': { body: health },
      'GET admin/platform/status': [status(true), status(false)],
    });
    as('seguridad', <ServiceStatus />);
    expect(await screen.findByText('Funciona a medias')).toBeTruthy();
    const task = screen.getByText('pagos programados').closest('tr')!;
    expect(within(task).getByText('Falla')).toBeTruthy();
    expect(within(task).getByText('1,2 s')).toBeTruthy();
    expect(screen.getByText('9 MB')).toBeTruthy();
    expect(screen.getByText('Entre todas ocupan 9 MB de 90 MB (10 %).')).toBeTruthy();
    expect(within(screen.getByText('Correo').closest('tr')!).getByText('Bien')).toBeTruthy();
    expect(within(screen.getByText('mensajes/[id]').closest('tr')!).getByText('3')).toBeTruthy();
    cleanup();
    as('seguridad', <ServiceStatus />);
    expect(await screen.findByText('Funcionando')).toBeTruthy();
  });

  test('antes de cerrarse por no usarla, la sesión avisa y deja seguir (LEG-06)', async () => {
    const calls = mockApi({
      'GET admin/session': {
        body: { member: { id: ME, name: 'Rosa F.', role: 'seguridad' }, expiresAt: LATER },
      },
    });
    const start = Date.now();
    const now = jest.spyOn(Date, 'now').mockReturnValue(start);
    render(<Shell>contenido</Shell>);
    expect(await screen.findByText(/Sesión · 29 min/)).toBeTruthy();
    expect(screen.queryByText('Seguir aquí')).toBeNull();
    cleanup();
    activity.at = start - 28 * 60_000;
    // La sesión ya abierta: volver a pedirla la habría alargado.
    now.mockReturnValue(start);
    render(<IdleWarning minutes={1} onStay={() => undefined} />);
    const before = calls.length;
    click('Seguir aquí');
    await waitFor(() => expect(calls).toHaveLength(before + 1));
    expect(activity.at).toBe(start);
    now.mockRestore();
  });
});

test('caducada por no usarla, no deja los datos a la vista: lleva a la entrada (RES-08)', async () => {
  jest.useFakeTimers();
  const session = {
    body: { member: { id: ME, name: 'Rosa F.', role: 'seguridad' }, expiresAt: LATER },
  };
  const calls = mockApi({ 'GET admin/session': session });
  render(<Shell>contenido</Shell>);
  await act(() => jest.advanceTimersByTimeAsync(30 * 60_000));
  expect(calls).toHaveLength(1);
  await act(() => jest.advanceTimersByTimeAsync(2 * 60_000));
  expect(calls).toHaveLength(2);
  jest.useRealTimers();
});

describe('uso anónimo en el resumen (TRV-12)', () => {
  test('suma los días por evento y pilar', async () => {
    const opened = { name: 'pilar.abierto', area: 'citas', to: null };
    mockApi({
      'GET admin/platform/summary': { body: [] },
      'GET admin/platform/usage': {
        body: [
          { ...opened, day: '2026-12-21', count: 3 },
          { ...opened, day: '2026-12-20', count: 2 },
        ],
      },
    });
    as('soporte', <Summary />);
    expect(await screen.findByText('Pilar abierto')).toBeTruthy();
    expect(screen.getByText('5')).toBeTruthy();
  });

  test('cada cola lleva a su página a quien la trabaja, y seguridad ve quién espera un acceso (JOR-03, JOR-05)', async () => {
    const queue = { pending: 2, oldestMinutes: 5, targetMinutes: 60, available: true };
    mockApi({
      'GET admin/platform/summary': {
        body: [
          { ...queue, queue: 'support' },
          { ...queue, queue: 'kyc' },
        ],
      },
      'GET admin/platform/usage': { body: [] },
      'GET admin/people/access': { body: { pending: [{ id: ID }], mine: [] } },
    });
    const { unmount } = as('soporte', <Summary />);
    const links = () => screen.queryAllByRole('link').map((link) => link.getAttribute('href'));
    await waitFor(() => expect(links()).toEqual(['/soporte']));
    unmount();
    as('seguridad', <Summary />);
    await waitFor(() => expect(links()).toContain('/accesos'));
  });
});

describe('mis llaves (PER-13)', () => {
  const key = (id: string) => ({ id, createdAt: NOW, lastUsedAt: null });

  test('con una sola avisa y no deja retirarla; la nueva se registra tras tocar la que ya vale', async () => {
    const challenge = { body: { challengeId: ID, options: {} } };
    const calls = mockApi({
      'GET admin/keys': [{ body: [key('vieja')] }, { body: [key('vieja'), key('nueva')] }],
      'POST admin/session/options': challenge,
      'POST admin/keys': { status: 201, body: { invite: 'codigo-corto', id: ID } },
      'POST admin/enroll/options': challenge,
      'POST admin/enroll': DONE,
    });
    as('soporte', <KeysPage />);
    await screen.findByText('Solo tienes una llave');
    expect(screen.queryByRole('button', { name: 'Retirar' })).toBeNull();

    click('Confirmar con mi llave');
    await screen.findByText(/conecta la nueva/);
    // Cancelar no obliga a empezar de cero.
    click('Registrar la llave nueva');
    await screen.findByText(/No se ha usado ninguna llave/);
    click('Registrar la llave nueva');
    await screen.findByText(/Llave registrada/);
    expect(calls.find(({ route }) => route === 'POST admin/enroll')?.body).toEqual({
      invite: 'codigo-corto',
      challengeId: ID,
      response: { id: 'nueva' },
    });
    expect(await screen.findAllByRole('button', { name: 'Retirar' })).toHaveLength(2);
    expect(screen.queryByText('Solo tienes una llave')).toBeNull();
  });
});
