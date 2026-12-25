'use client';
import {
  STAFF_ROLES,
  type StaffInviteCreated,
  type StaffPendingInvite,
  type StaffRole,
  type StaffTeam,
  type StaffTeamMember,
} from '@lumen/contracts';
import { useState } from 'react';
import { useStaffSession } from '@/components/Shell';
import {
  Alert,
  Badge,
  Button,
  ConfirmButton,
  Field,
  Loaded,
  Page,
  Result,
  Table,
} from '@/components/ui';
import { api } from '@/lib/api';
import { ROLE, formatDateTime } from '@/lib/text';
import { useAction, type RunAction } from '@/lib/useAction';
import { useResource } from '@/lib/useResource';

function Members({ members, run }: { members: StaffTeamMember[]; run: RunAction }) {
  const me = useStaffSession().member.id;
  const guards = members.filter((m) => m.active && m.role === 'seguridad').length;
  return (
    <section className="card" aria-label="Personas con acceso">
      <strong>Personas con acceso</strong>
      {guards < 2 ? (
        <Alert title="Solo hay una persona de Seguridad">
          Sin otra no hay quien apruebe sus invitaciones ni quien entre si pierde la llave.
        </Alert>
      ) : null}
      <Table label="Personas con acceso" head={['Nombre', 'Función', 'Desde', 'Acción']}>
        {members.map((m) => (
          <tr key={m.id}>
            <td>{m.name}</td>
            <td>{ROLE[m.role]}</td>
            <td>{formatDateTime(m.since)}</td>
            <td>
              {!m.active ? (
                <Badge>De baja</Badge>
              ) : m.id === me ? (
                <Badge tone="info">Tú</Badge>
              ) : (
                <ConfirmButton
                  small
                  label="Dar de baja"
                  confirm={`Dar de baja a ${m.name}`}
                  onConfirm={() =>
                    run(
                      () => api('POST', `staff/${m.id}/disable`),
                      `${m.name} ya no puede entrar en el panel.`,
                    )
                  }
                />
              )}
            </td>
          </tr>
        ))}
      </Table>
    </section>
  );
}

function Invites({ invites, run }: { invites: StaffPendingInvite[]; run: RunAction }) {
  if (invites.length === 0) return null;
  return (
    <section className="card" aria-label="Invitaciones por usar">
      <strong>Invitaciones por usar</strong>
      <Table
        label="Invitaciones por usar"
        head={['Para', 'Función', 'La creó', 'Caduca', 'Acción']}
      >
        {invites.map((i) => (
          <tr key={i.id}>
            <td>{i.name}</td>
            <td>{ROLE[i.role]}</td>
            <td>{i.invitedBy ?? 'Arranque'}</td>
            <td>{formatDateTime(i.expiresAt)}</td>
            <td>
              {i.approved ? (
                <Badge tone="success">Lista</Badge>
              ) : i.canApprove ? (
                <Button
                  small
                  onClick={() =>
                    run(
                      () => api('POST', `invites/${i.id}/approve`),
                      `Invitación de ${i.name} aprobada.`,
                    )
                  }
                >
                  Aprobar
                </Button>
              ) : (
                <Badge tone="warning">Falta que la apruebe otra persona</Badge>
              )}{' '}
              <ConfirmButton
                small
                variant="secondary"
                label="Anular"
                confirm={`Anular la de ${i.name}`}
                onConfirm={() =>
                  run(
                    () => api('POST', `invites/${i.id}/cancel`),
                    `El código de ${i.name} ya no vale. Si lo ha perdido, crea otra invitación.`,
                  )
                }
              />
            </td>
          </tr>
        ))}
      </Table>
    </section>
  );
}

function InviteForm({ onCreated }: { onCreated: () => void }) {
  const [name, setName] = useState('');
  const [role, setRole] = useState<StaffRole>('soporte');
  const [created, setCreated] = useState<StaffInviteCreated | null>(null);
  const { result, run } = useAction(onCreated);
  const invite = async () => {
    setCreated(null);
    await run(async () => {
      setCreated(await api<StaffInviteCreated>('POST', 'invites', { name: name.trim(), role }));
      setName('');
    }, 'Invitación creada. El código solo se muestra esta vez.');
  };
  return (
    <section className="card" aria-label="Invitar a una persona">
      <strong>Invitar a una persona</strong>
      <div className="row row--end">
        <Field label="Nombre">
          {(control) => (
            <input
              {...control}
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <Field label="Función">
          {(control) => (
            <select
              {...control}
              value={role}
              onChange={(e) => setRole(e.target.value as StaffRole)}
            >
              {STAFF_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE[r]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Button onClick={invite} disabled={name.trim().length < 2}>
          Crear invitación
        </Button>
      </div>
      <Result value={result}>
        {created ? (
          <>
            <code>{created.invite}</code>
            {created.needsApproval ? (
              <span className="mut">No sirve hasta que la apruebe otra persona de seguridad.</span>
            ) : null}
          </>
        ) : null}
      </Result>
    </section>
  );
}

/** Personal del panel (SEG-52): quién entra, invitaciones con segunda aprobación y bajas. */
export default function StaffPage() {
  const team = useResource(() => api<StaffTeam>('GET', 'staff'), []);
  const { result, run } = useAction(team.reload);
  return (
    <Page title="Personal">
      <Loaded resource={team}>
        {({ members, invites }) => (
          <>
            <Members members={members} run={run} />
            <Invites invites={invites} run={run} />
          </>
        )}
      </Loaded>
      <Result value={result} />
      <InviteForm onCreated={team.reload} />
    </Page>
  );
}
