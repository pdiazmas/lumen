'use client';
import type { AccountDetail, AccountEvent } from '@lumen/contracts';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { AccessRequest } from '@/components/AccessRequest';
import { Loading, Page, Table, TemporaryAccess } from '@/components/ui';
import { api } from '@/lib/api';
import { ACCOUNT_STATUS, ORIGIN, formatDate } from '@/lib/text';
import { useResource } from '@/lib/useResource';

const EVENT: Record<AccountEvent['kind'], string> = {
  denuncia: 'Denuncia recibida',
  decision: 'Decisión',
  verificacion: 'Verificación',
};

/** Ficha de usuario (d-adm-usuario): acceso temporal, registrado y ligado a un caso. */
export default function AccountPage() {
  const { id } = useParams<{ id: string }>();
  const [askMore, setAskMore] = useState(false);
  const { data, error, reload } = useResource(
    () => api<AccountDetail>('GET', `people/accounts/${id}`),
    [id],
  );

  if (error === 'FORBIDDEN')
    return (
      <Page title="Ficha de usuario">
        <AccessRequest accountId={id} scope="caso" onGranted={reload} />
      </Page>
    );
  if (!data)
    return (
      <Page title="Ficha de usuario">
        <Loading error={error} />
      </Page>
    );

  const { account, events, contact, openCaseId } = data;
  const decide = (action: 'restringir' | 'cerrar') => `/moderacion/${openCaseId}?accion=${action}`;
  return (
    <Page title="Ficha de usuario">
      <TemporaryAccess />
      <div className="row">
        <div className="avatar" aria-hidden>
          {(account.username ?? '?').slice(0, 2).toUpperCase()}
        </div>
        <div>
          <div className="t-title-sm">{account.username ? `@${account.username}` : account.id}</div>
          <div className="t-body-sm mut">
            {ACCOUNT_STATUS[account.status]} · Alta el {formatDate(account.createdAt)} ·{' '}
            {account.reports} denuncias
          </div>
        </div>
      </div>
      {contact ? (
        <div className="card">
          <strong>Contacto (acceso aprobado)</strong>
          <span>Teléfono: {contact.phone ?? '—'}</span>
          <span>Correo: {contact.email ?? '—'}</span>
        </div>
      ) : null}
      <Table head={['Fecha', 'Evento', 'Pilar', 'Detalle']}>
        {events.map((e, i) => (
          <tr key={`${e.at}-${i}`}>
            <td>{formatDate(e.at)}</td>
            <td>{EVENT[e.kind]}</td>
            <td>{ORIGIN[e.origin]}</td>
            <td>{e.detail}</td>
          </tr>
        ))}
      </Table>
      <div className="row">
        {openCaseId ? (
          <>
            <Link className="btn btn--secondary" href={decide('restringir')}>
              Restringir
            </Link>
            <Link className="btn btn--danger" href={decide('cerrar')}>
              Cerrar cuenta
            </Link>
          </>
        ) : (
          <span className="t-body-sm mut">
            Restringir o cerrar exige una decisión motivada en un caso abierto.
          </span>
        )}
        {contact ? null : (
          <button type="button" className="btn btn--secondary" onClick={() => setAskMore(true)}>
            Pedir acceso a más datos
          </button>
        )}
      </div>
      {askMore ? <AccessRequest accountId={id} scope="contacto" onGranted={reload} /> : null}
    </Page>
  );
}
