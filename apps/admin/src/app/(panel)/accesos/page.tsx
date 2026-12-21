'use client';
import type { AccessGrant, AccessGrantList, AuditPage } from '@lumen/contracts';
import { useState } from 'react';
import { can, useStaffSession } from '@/components/Shell';
import { Alert, Button, Chips, Loading, Page, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { ROLE, formatDateTime } from '@/lib/text';
import { useResource } from '@/lib/useResource';

const PERIODS = [
  ['1', 'Hoy'],
  ['7', '7 días'],
  ['30', '30 días'],
] as const;

function PendingGrants({ grants, onDecided }: { grants: AccessGrant[]; onDecided: () => void }) {
  const [failed, setFailed] = useState(false);
  const decide = async (id: string, approve: boolean) => {
    setFailed(false);
    await api('POST', `people/access/${id}`, { approve }).then(onDecided, () => setFailed(true));
  };
  if (grants.length === 0) return null;
  return (
    <section className="card" aria-label="Accesos por aprobar">
      <strong>Accesos por aprobar</strong>
      <Table head={['Quién', 'Caso', 'Motivo', '']}>
        {grants.map((g) => (
          <tr key={g.id}>
            <td>
              {g.staff.name} · {ROLE[g.staff.role]}
            </td>
            <td>{g.caseRef}</td>
            <td>{g.justification}</td>
            <td className="row">
              <Button small onClick={() => decide(g.id, true)}>
                Aprobar 30 min
              </Button>
              <Button small variant="secondary" onClick={() => decide(g.id, false)}>
                Rechazar
              </Button>
            </td>
          </tr>
        ))}
      </Table>
      {failed ? (
        <Alert tone="danger" title="Un acceso lo aprueba otra persona distinta de quien lo pide." />
      ) : null}
    </section>
  );
}

/** Registro de accesos (d-adm-accesos): inmutable y encadenado. */
export default function AccessLog() {
  const session = useStaffSession();
  const [days, setDays] = useState<(typeof PERIODS)[number][0]>('7');
  const [query, setQuery] = useState('');
  const audit = useResource(() => api<AuditPage>('GET', `platform/audit?days=${days}`), [days]);
  const grants = useResource(() => api<AccessGrantList>('GET', 'people/access'), []);
  const term = query.trim().toLowerCase();
  const entries = audit.data?.entries.filter(
    (e) =>
      !term || [e.staff?.name, e.caseRef, e.subject].some((v) => v?.toLowerCase().includes(term)),
  );
  return (
    <Page title="Registro de accesos">
      {can(session, 'access') && grants.data ? (
        <PendingGrants grants={grants.data.pending} onDecided={grants.reload} />
      ) : null}
      <div className="row">
        <input
          className="search"
          type="search"
          aria-label="Buscar por persona o caso"
          placeholder="Buscar por persona o caso"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <span className="sp" />
        <Chips options={PERIODS} value={days} onChange={setDays} />
      </div>
      {!audit.data || !entries ? (
        <Loading error={audit.error} />
      ) : (
        <>
          {audit.data.intact ? null : (
            <Alert tone="danger" title="El registro no cuadra">
              La cadena de comprobación está rota: avisa a seguridad.
            </Alert>
          )}
          <Table head={['Cuándo', 'Quién', 'Qué consultó', 'Caso', 'Aprobado por']}>
            {entries.map((e) => (
              <tr key={e.seq}>
                <td>{formatDateTime(e.at)}</td>
                <td>{e.staff ? `${e.staff.name} · ${ROLE[e.staff.role]}` : 'Sistema'}</td>
                <td>{e.action}</td>
                <td>{e.caseRef ?? '—'}</td>
                <td>{e.approvedBy ?? '—'}</td>
              </tr>
            ))}
          </Table>
        </>
      )}
      <p className="t-body-sm mut">
        Registro inmutable. Los mensajes cifrados no son accesibles para nadie del equipo.
      </p>
    </Page>
  );
}
