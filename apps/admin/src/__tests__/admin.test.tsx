import type { ModerationCase, QueueStats } from '@lumen/contracts';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Summary, { QueueBadge } from '@/app/(panel)/page';
import StaffPage from '@/app/(panel)/personal/page';
import Support from '@/app/(panel)/soporte/page';
import AccountPage from '@/app/(panel)/usuarios/[id]/page';
import { DecisionForm } from '@/components/DecisionForm';
import { StaffSessionContext } from '@/components/Shell';
import { contentSecurityPolicy } from '@/lib/csp';
import { mockApi } from './helpers';

const ACCOUNT = '0191e7a0-0000-7000-8000-00000000000a';

jest.mock('next/navigation', () => ({
  useParams: () => ({ id: '0191e7a0-0000-7000-8000-00000000000a' }),
  useRouter: () => ({ replace: jest.fn() }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
}));

const item: ModerationCase = {
  id: '0191e7a0-0000-7000-8000-000000000001',
  ref: 'M-1',
  origin: 'social',
  target: 'publicacion',
  reason: 'acoso',
  detection: 'usuario',
  urgent: true,
  status: 'abierto',
  reports: 2,
  accountId: ACCOUNT,
  openedAt: new Date().toISOString(),
};

beforeEach(() => sessionStorage.setItem('lumen.staff', 'token-de-prueba'));

describe('decisión motivada (TRV-07, CUM-02)', () => {
  test('sin motivos suficientes no se envía', async () => {
    const calls = mockApi();
    render(<DecisionForm item={item} initialAction="retirar" onDecided={jest.fn()} />);
    fireEvent.change(screen.getByLabelText('Motivos que leerá la persona'), {
      target: { value: 'corto' },
    });
    fireEvent.click(screen.getByText('Guardar decisión'));
    expect(await screen.findByText(/20 caracteres o más/)).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  test('envía acción, fundamento y motivos con la sesión del personal', async () => {
    const calls = mockApi({ status: 204 });
    const onDecided = jest.fn();
    render(<DecisionForm item={item} initialAction={null} onDecided={onDecided} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retirar contenido' }));
    fireEvent.change(screen.getByLabelText('Fundamento'), { target: { value: 'ilegal' } });
    fireEvent.change(screen.getByLabelText('Motivos que leerá la persona'), {
      target: { value: 'La publicación insulta y amenaza a otra persona de forma reiterada.' },
    });
    fireEvent.click(screen.getByText('Guardar decisión'));
    await waitFor(() => expect(onDecided).toHaveBeenCalled());
    expect(calls[0]).toMatchObject({
      method: 'POST',
      url: expect.stringContaining(`/v1/admin/moderation/cases/${item.id}/decision`),
      body: { action: 'retirar', ground: 'ilegal' },
    });
    const init = (global.fetch as jest.Mock).mock.calls[0][1] as RequestInit;
    expect(init.headers).toMatchObject({ Authorization: 'Bearer token-de-prueba' });
  });

  test('retirar solo se ofrece para contenido; una cuenta se restringe o se cierra', () => {
    mockApi();
    render(
      <DecisionForm
        item={{ ...item, target: 'cuenta' }}
        initialAction={null}
        onDecided={jest.fn()}
      />,
    );
    expect(
      (screen.getByRole('button', { name: 'Retirar contenido' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Cerrar cuenta' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });
});

describe('ficha de usuario con acceso temporal (SEC-21)', () => {
  test('sin acceso pide un caso y una justificación', async () => {
    const calls = mockApi(
      { status: 403, body: { error: { code: 'FORBIDDEN', message: 'No' } } },
      { body: { status: 'activo' } },
      {
        body: {
          account: {
            id: ACCOUNT,
            username: 'adrianr',
            status: 'activa',
            verification: 'approved',
            createdAt: '2026-12-01T10:00:00.000Z',
            reports: 1,
          },
          events: [],
          openCaseId: null,
          contact: null,
        },
      },
    );
    render(<AccountPage />);
    fireEvent.change(await screen.findByLabelText('Caso'), { target: { value: 'M-1' } });
    fireEvent.change(screen.getByLabelText('Por qué lo necesitas'), {
      target: { value: 'Reviso la denuncia por acoso de este caso.' },
    });
    fireEvent.click(screen.getByText('Pedir acceso'));
    expect(await screen.findByText('@adrianr')).toBeTruthy();
    expect(calls[1]).toMatchObject({ body: { accountId: ACCOUNT, scope: 'caso', caseRef: 'M-1' } });
    expect(screen.getByText(/Restringir o cerrar exige una decisión motivada/)).toBeTruthy();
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
  test('abre la conversación y contesta con la sesión del personal', async () => {
    const supportCase = {
      id: '0191e7a0-0000-7000-8000-000000000051',
      ref: 'S-1',
      topic: 'nucleo',
      subject: 'No me llega el código',
      status: 'abierto',
      awaiting: 'equipo',
      openedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      accountId: ACCOUNT,
      waitingMinutes: 12,
    };
    const thread = {
      case: supportCase,
      messages: [
        {
          id: supportCase.id,
          from: 'persona',
          staffName: null,
          text: 'Lo he pedido tres veces.',
          sentAt: supportCase.openedAt,
        },
      ],
    };
    // Las colas de Comida y de la Tienda se piden antes que la de casos: van vacías.
    const calls = mockApi(
      { body: [] },
      { body: [] },
      { body: [supportCase] },
      { body: thread },
      { status: 204 },
      { body: thread },
      { body: [supportCase] },
    );
    render(<Support />);
    fireEvent.click(await screen.findByRole('button', { name: 'S-1' }));
    expect(await screen.findByText('Lo he pedido tres veces.')).toBeTruthy();
    expect(screen.getByText('No pidas ni aceptes códigos')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Respuesta'), {
      target: { value: 'Te lo reenvío ahora.' },
    });
    fireEvent.click(screen.getByText('Responder'));
    await waitFor(() =>
      expect(calls[4]).toMatchObject({
        method: 'POST',
        url: expect.stringContaining(`/v1/admin/support/cases/${supportCase.id}/messages`),
        body: { text: 'Te lo reenvío ahora.' },
      }),
    );
  });

  test('un pedido que no llegó y el restaurante no acepta: soporte lo devuelve o lo deniega (SEG-28)', async () => {
    const claim = {
      orderId: '0191e7a0-0000-7000-8000-000000000061',
      restaurantName: 'Can Segre',
      items: [{ name: 'Arroz de montaña', quantity: 2 }],
      totalCents: 3090,
      text: 'No vino nadie.',
      createdAt: new Date().toISOString(),
    };
    const calls = mockApi(
      { body: [claim] },
      { body: [] },
      { body: [] },
      { status: 204 },
      { body: [] },
    );
    render(<Support />);
    expect(await screen.findByText('Can Segre')).toBeTruthy();
    expect(screen.getByText(/2 × Arroz de montaña/)).toBeTruthy();
    expect(screen.getByText(/30,90/)).toBeTruthy();
    fireEvent.click(screen.getByText('Devolver'));
    await waitFor(() =>
      expect(calls[3]).toMatchObject({
        method: 'POST',
        url: expect.stringContaining(`/v1/admin/support/order-claims/${claim.orderId}`),
        body: { refund: true },
      }),
    );
  });

  test('un desacuerdo de la Tienda enseña las dos versiones y se decide (TIE-06)', async () => {
    const dispute = {
      orderId: '0191e7a0-0000-7000-8000-000000000071',
      shopName: 'Taller Nou',
      items: [{ name: 'Taza de gres', quantity: 1 }],
      totalCents: 2150,
      kind: 'incidencia',
      buyerText: 'No está en el buzón.',
      shopText: 'Consta como entregado.',
      tracking: 'AB123',
      returnTracking: '',
      disputedAt: new Date().toISOString(),
    };
    const calls = mockApi(
      { body: [] },
      { body: [dispute] },
      { body: [] },
      { status: 204 },
      { body: [] },
    );
    render(<Support />);
    expect(await screen.findByText('No está en el buzón.')).toBeTruthy();
    expect(screen.getByText('Consta como entregado.')).toBeTruthy();
    fireEvent.click(screen.getByText('Dar la razón a la tienda'));
    await waitFor(() =>
      expect(calls[3]).toMatchObject({
        url: expect.stringContaining(`/v1/admin/support/shop-disputes/${dispute.orderId}`),
        body: { refund: false },
      }),
    );
  });
});

describe('personal del panel (SEG-52)', () => {
  it('lista el personal, aprueba la invitación de otra persona y da de baja', async () => {
    const now = new Date().toISOString();
    const member = (id: string, name: string, role: string) => ({
      id: `0191e7a0-0000-7000-8000-0000000000${id}`,
      name,
      role,
      active: true,
      since: now,
    });
    const team = {
      members: [member('b1', 'Rosa F.', 'seguridad'), member('b2', 'Núria V.', 'moderacion')],
      invites: [
        {
          id: '0191e7a0-0000-7000-8000-0000000000c1',
          name: 'Ana P.',
          role: 'operaciones',
          invitedBy: 'Marc T.',
          expiresAt: now,
          approved: false,
          canApprove: true,
        },
      ],
    };
    const calls = mockApi({ body: team }, { status: 204 }, { body: team }, { status: 204 });
    render(
      <StaffSessionContext.Provider value={{ member: team.members[0], expiresAt: now } as never}>
        <StaffPage />
      </StaffSessionContext.Provider>,
    );
    expect(await screen.findByText('Núria V.')).toBeTruthy();
    expect(screen.getByText('Tú')).toBeTruthy();
    fireEvent.click(screen.getByText('Aprobar'));
    await waitFor(() =>
      expect(calls[1]).toMatchObject({
        method: 'POST',
        url: expect.stringContaining(`/v1/admin/invites/${team.invites[0]!.id}/approve`),
      }),
    );
    await waitFor(() => expect(calls).toHaveLength(3));
    fireEvent.click(screen.getByText('Dar de baja'));
    expect(calls).toHaveLength(3);
    fireEvent.click(screen.getByText('Confirmar la baja'));
    await waitFor(() =>
      expect(calls[3]).toMatchObject({
        method: 'POST',
        url: expect.stringContaining(`/v1/admin/staff/${team.members[1]!.id}/disable`),
      }),
    );
  });
});

describe('uso anónimo en el resumen (TRV-12)', () => {
  test('suma los días por evento y pilar', async () => {
    const opened = { name: 'pilar.abierto', area: 'citas', to: null };
    mockApi(
      { body: [] },
      {
        body: [
          { ...opened, day: '2026-12-21', count: 3 },
          { ...opened, day: '2026-12-20', count: 2 },
        ],
      },
    );
    render(<Summary />);
    expect(await screen.findByText('Pilar abierto')).toBeTruthy();
    expect(screen.getByText('5')).toBeTruthy();
  });
});
