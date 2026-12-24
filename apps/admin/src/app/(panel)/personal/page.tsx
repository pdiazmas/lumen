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
import { Alert, Badge, Button, Loading, Page, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { ROLE, formatDateTime } from '@/lib/text';
import { useResource } from '@/lib/useResource';

type Reload = { onChanged: () => void };

function Members({ members, onChanged }: { members: StaffTeamMember[] } & Reload) {
  const me = useStaffSession().member.id;
  const [failed, setFailed] = useState(false);
  // La baja cierra las sesiones de la persona: se pide confirmarla en la misma fila.
  const [confirming, setConfirming] = useState<string | null>(null);
  const disable = async (id: string) => {
    setFailed(false);
    setConfirming(null);
    await api('POST', `staff/${id}/disable`).then(onChanged, () => setFailed(true));
  };
  return (
    <section className="card" aria-label="Personas con acceso">
      <strong>Personas con acceso</strong>
      <Table head={['Nombre', 'Función', 'Desde', '']}>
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
              ) : confirming === m.id ? (
                <span className="row">
                  <Button small variant="danger" onClick={() => disable(m.id)}>
                    Confirmar la baja
                  </Button>
                  <Button small variant="secondary" onClick={() => setConfirming(null)}>
                    Cancelar
                  </Button>
                </span>
              ) : (
                <Button small variant="danger" onClick={() => setConfirming(m.id)}>
                  Dar de baja
                </Button>
              )}
            </td>
          </tr>
        ))}
      </Table>
      {failed ? <Alert tone="danger" title="No se ha podido dar de baja." /> : null}
    </section>
  );
}

function Invites({ invites, onChanged }: { invites: StaffPendingInvite[] } & Reload) {
  const [failed, setFailed] = useState(false);
  const approve = async (id: string) => {
    setFailed(false);
    await api('POST', `invites/${id}/approve`).then(onChanged, () => setFailed(true));
  };
  if (invites.length === 0) return null;
  return (
    <section className="card" aria-label="Invitaciones por usar">
      <strong>Invitaciones por usar</strong>
      <Table head={['Para', 'Función', 'La creó', 'Caduca', '']}>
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
                <Button small onClick={() => approve(i.id)}>
                  Aprobar
                </Button>
              ) : (
                <Badge tone="warning">Falta que la apruebe otra persona</Badge>
              )}
            </td>
          </tr>
        ))}
      </Table>
      {failed ? (
        <Alert tone="danger" title="Una invitación la aprueba otra persona de seguridad." />
      ) : null}
    </section>
  );
}

function InviteForm({ onChanged }: Reload) {
  const [name, setName] = useState('');
  const [role, setRole] = useState<StaffRole>('soporte');
  const [created, setCreated] = useState<StaffInviteCreated | null>(null);
  const [failed, setFailed] = useState(false);
  const invite = async () => {
    setFailed(false);
    await api<StaffInviteCreated>('POST', 'invites', { name: name.trim(), role }).then(
      (result) => {
        setCreated(result);
        setName('');
        onChanged();
      },
      () => setFailed(true),
    );
  };
  return (
    <section className="card" aria-label="Invitar a una persona">
      <strong>Invitar a una persona</strong>
      <div className="row">
        <input
          className="search"
          aria-label="Nombre"
          placeholder="Nombre"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <select
          className="search"
          aria-label="Función"
          value={role}
          onChange={(e) => setRole(e.target.value as StaffRole)}
        >
          {STAFF_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE[r]}
            </option>
          ))}
        </select>
        <Button onClick={invite} disabled={name.trim().length < 2}>
          Crear invitación
        </Button>
      </div>
      {created ? (
        <Alert
          tone="info"
          title={
            created.needsApproval
              ? 'Invitación creada. No sirve hasta que la apruebe otra persona de seguridad.'
              : 'Invitación creada. Solo se muestra esta vez.'
          }
        >
          <code>{created.invite}</code>
        </Alert>
      ) : null}
      {failed ? <Alert tone="danger" title="No se ha podido crear la invitación." /> : null}
    </section>
  );
}

/** Personal del panel (SEG-52): quién entra, invitaciones con segunda aprobación y bajas. */
export default function StaffPage() {
  const team = useResource(() => api<StaffTeam>('GET', 'staff'), []);
  return (
    <Page title="Personal">
      {team.data ? (
        <>
          <Members members={team.data.members} onChanged={team.reload} />
          <Invites invites={team.data.invites} onChanged={team.reload} />
          <InviteForm onChanged={team.reload} />
        </>
      ) : (
        <Loading error={team.error} />
      )}
    </Page>
  );
}
