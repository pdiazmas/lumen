'use client';
import type { AccessGrantList, AuditPage, PendingGrant } from '@lumen/contracts';
import { useState } from 'react';
import { can, useStaffSession } from '@/components/Shell';
import { Alert, Button, Chips, Loaded, Page, Result, SearchForm, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { NOT_INDEPENDENT, ROLE, formatDateTime, personName } from '@/lib/text';
import { useAction } from '@/lib/useAction';
import { useResource } from '@/lib/useResource';

const PERIODS = [
  ['1', 'Hoy'],
  ['7', '7 días'],
  ['30', '30 días'],
  ['90', '90 días'],
] as const;

const SCOPE: Record<PendingGrant['scope'], string> = {
  caso: 'La ficha',
  contacto: 'Teléfono y correo',
};

const asked = ({ staff, username, accountId }: PendingGrant) =>
  `${staff.name}, datos de ${personName(username, accountId)}`;

function PendingGrants() {
  const grants = useResource(() => api<AccessGrantList>('GET', 'people/access'), []);
  const { result, run } = useAction(grants.reload);
  const decide = (id: string, approve: boolean) =>
    run(
      () => api('POST', `people/access/${id}`, { approve }),
      approve ? 'Acceso aprobado durante 30 minutos.' : 'Acceso rechazado.',
      {
        CONFLICT: 'La petición ha caducado o ya la ha resuelto otra persona.',
        FORBIDDEN: NOT_INDEPENDENT,
      },
    );
  return (
    <>
      <Loaded resource={grants}>
        {({ pending }) =>
          pending.length === 0 ? null : (
            <section className="card" aria-label="Accesos por aprobar">
              <h2>Accesos por aprobar</h2>
              <Table
                label="Accesos por aprobar"
                head={['Quién lo pide', 'Datos de', 'Qué abre', 'Caso', 'Acción']}
              >
                {pending.flatMap((g) => [
                  <tr key={g.id} className="joined">
                    <td className="free">
                      {g.staff.name} · {ROLE[g.staff.role]}
                    </td>
                    <td className="free">{personName(g.username, g.accountId)}</td>
                    <td>{SCOPE[g.scope]}</td>
                    <td className="fix">{g.caseRef}</td>
                    <td>
                      <div className="row">
                        <Button
                          small
                          aria-label={`Aprobar 30 min: ${asked(g)}`}
                          onClick={() => decide(g.id, true)}
                        >
                          Aprobar 30 min
                        </Button>
                        <Button
                          small
                          variant="secondary"
                          aria-label={`Rechazar: ${asked(g)}`}
                          onClick={() => decide(g.id, false)}
                        >
                          Rechazar
                        </Button>
                      </div>
                    </td>
                  </tr>,
                  <tr key={`${g.id}-motivo`}>
                    <td className="free" colSpan={5}>
                      <span className="mut">Motivo:</span> <bdi>{g.justification}</bdi>
                    </td>
                  </tr>,
                ])}
              </Table>
            </section>
          )
        }
      </Loaded>
      <Result value={result} />
    </>
  );
}

/** Registro de accesos (d-adm-accesos): inmutable y encadenado. */
export default function AccessLog() {
  const session = useStaffSession();
  const [days, setDays] = useState<(typeof PERIODS)[number][0]>('7');
  const [text, setText] = useState('');
  const [before, setBefore] = useState<number | null>(null);
  const params = new URLSearchParams({
    days,
    ...(text && { text }),
    ...(before !== null && { before: String(before) }),
  }).toString();
  const audit = useResource(() => api<AuditPage>('GET', `platform/audit?${params}`), [params]);
  return (
    <Page title="Registro de accesos">
      {can(session, 'access') ? <PendingGrants /> : null}
      <div className="row">
        <SearchForm
          label="Buscar por persona del equipo, acción, caso o identificador de una cuenta"
          onSearch={(value) => {
            setBefore(null);
            setText(value);
          }}
        />
        <span className="sp" />
        <Chips
          label="Desde cuándo"
          options={PERIODS}
          value={days}
          onChange={(value) => {
            setBefore(null);
            setDays(value);
          }}
        />
      </div>
      <Loaded
        resource={audit}
        found={({ entries: { length } }) =>
          length === 0 ? 'Sin resultados' : length === 1 ? '1 línea' : `${length} líneas`
        }
      >
        {({ entries, next, intact }) => (
          <>
            {intact ? null : (
              <Alert tone="danger" title="El registro no cuadra">
                La cadena de comprobación está rota: avisa a seguridad.
              </Alert>
            )}
            <Table
              label="Registro de accesos"
              head={['Cuándo', 'Quién', 'Qué consultó', 'Caso', 'Aprobado por']}
              empty="No hay nada en esos días."
            >
              {entries.map((e) => (
                <tr key={e.seq}>
                  <td className="fix">{formatDateTime(e.at)}</td>
                  <td className="free">
                    {e.staff ? `${e.staff.name} · ${ROLE[e.staff.role]}` : 'Sistema'}
                  </td>
                  <td className="free">{e.action}</td>
                  <td className="fix">{e.caseRef ?? '—'}</td>
                  <td>{e.approvedBy ?? '—'}</td>
                </tr>
              ))}
            </Table>
            <div className="row">
              {before === null ? null : (
                <Button small variant="secondary" onClick={() => setBefore(null)}>
                  Volver a lo último
                </Button>
              )}
              {next === null ? null : (
                <Button small variant="secondary" onClick={() => setBefore(next)}>
                  Ver anteriores
                </Button>
              )}
            </div>
          </>
        )}
      </Loaded>
      <p className="t-body-sm mut">
        Registro inmutable. Los mensajes cifrados no son accesibles para nadie del equipo.
      </p>
    </Page>
  );
}
