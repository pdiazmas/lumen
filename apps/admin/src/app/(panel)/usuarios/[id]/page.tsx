'use client';
import type {
  AccountDetail,
  AccountEvent,
  DecisionAction,
  ModerationCase,
  ModerationReason,
} from '@lumen/contracts';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { AccessRequest } from '@/components/AccessRequest';
import { can, useStaffSession } from '@/components/Shell';
import { Button, Loaded, Page, Table, TemporaryAccess } from '@/components/ui';
import { api } from '@/lib/api';
import {
  ACCOUNT_STATUS,
  ACTION,
  ORIGIN,
  REASON,
  VERIFICATION_RESULT,
  formatDate,
  personName,
  reports,
} from '@/lib/text';
import { isForbidden, useResource } from '@/lib/useResource';

const EVENT: Record<AccountEvent['kind'], { label: string; detail: (value: string) => string }> = {
  denuncia: { label: 'Denuncia recibida', detail: (v) => REASON[v as ModerationReason] },
  decision: { label: 'Decisión', detail: (v) => ACTION[v as DecisionAction] },
  verificacion: { label: 'Verificación', detail: (v) => VERIFICATION_RESULT[v] ?? v },
};

/** Restringir o cerrar una cuenta exige una decisión motivada, y se toma desde uno de sus casos. */
function OpenCases({ cases }: { cases: ModerationCase[] }) {
  return (
    <section aria-label="Casos abiertos">
      <h2 className="t-title-sm">Casos abiertos</h2>
      <Table
        label="Casos abiertos"
        head={['Caso', 'Motivo', 'Pilar', 'Acción']}
        empty="Restringir o cerrar la cuenta exige una decisión motivada en un caso abierto, y no hay ninguno."
      >
        {cases.map((c) => (
          <tr key={c.id}>
            <td className="fix">{c.ref}</td>
            <td>{REASON[c.reason]}</td>
            <td>{ORIGIN[c.origin]}</td>
            <td>
              <Link
                className="btn btn--secondary btn--sm"
                href={`/moderacion/${c.id}`}
                aria-label={`Decidir ${c.ref}`}
              >
                Decidir
              </Link>
            </td>
          </tr>
        ))}
      </Table>
    </section>
  );
}

function Detail({ detail, onAsk }: { detail: AccountDetail; onAsk: () => void }) {
  const session = useStaffSession();
  const { account, events, contact, openCases } = detail;
  return (
    <>
      <div className="row">
        <div className="avatar" aria-hidden>
          {(account.username ?? '?').slice(0, 2).toUpperCase()}
        </div>
        <div>
          <div className="t-title-sm">{personName(account.username, account.id)}</div>
          <div className="t-body-sm mut">
            {ACCOUNT_STATUS[account.status]} · Alta el {formatDate(account.createdAt)} ·{' '}
            {reports(account.reports)}
          </div>
        </div>
      </div>
      {contact ? (
        <div className="card">
          <h2>Contacto (acceso aprobado)</h2>
          <span>Teléfono: {contact.phone ?? '—'}</span>
          <span>Correo: {contact.email ?? '—'}</span>
        </div>
      ) : (
        <div className="row">
          <Button small variant="secondary" onClick={onAsk}>
            Pedir teléfono y correo
          </Button>
        </div>
      )}
      <Table
        label="Historial"
        head={['Fecha', 'Suceso', 'Caso', 'Pilar', 'Detalle', 'Quién']}
        empty="Sin denuncias, decisiones ni verificaciones."
      >
        {events.map((e, i) => (
          <tr key={`${e.at}-${i}`}>
            <td className="fix">{formatDate(e.at)}</td>
            <td>{EVENT[e.kind].label}</td>
            <td className="fix">{e.caseRef ?? '—'}</td>
            <td>{ORIGIN[e.origin]}</td>
            <td>{EVENT[e.kind].detail(e.detail)}</td>
            <td>{e.by.join(' y ') || '—'}</td>
          </tr>
        ))}
      </Table>
      {can(session, 'moderation') ? <OpenCases cases={openCases} /> : null}
    </>
  );
}

/** Ficha de usuario (d-adm-usuario): acceso temporal, registrado y ligado a un caso. */
export default function AccountPage() {
  const { id } = useParams<{ id: string }>();
  const caseRef = useSearchParams().get('caso') ?? '';
  const [asking, setAsking] = useState(false);
  const account = useResource(() => api<AccountDetail>('GET', `people/accounts/${id}`), [id]);
  return (
    <Page title="Ficha de usuario">
      {isForbidden(account.error) ? (
        <AccessRequest
          accountId={id}
          scope="caso"
          initialRef={caseRef}
          onGranted={account.reload}
        />
      ) : (
        <>
          <TemporaryAccess />
          <Loaded resource={account}>
            {(detail) => <Detail detail={detail} onAsk={() => setAsking(true)} />}
          </Loaded>
          {asking && account.data?.contact === null ? (
            <AccessRequest
              accountId={id}
              scope="contacto"
              initialRef={caseRef}
              onGranted={account.reload}
            />
          ) : null}
        </>
      )}
    </Page>
  );
}
