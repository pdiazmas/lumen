'use client';
import type { AccountFilter, StaffAccount } from '@lumen/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Chips, Loading, Page, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { ACCOUNT_STATUS, VERIFICATION, formatDate } from '@/lib/text';
import { useResource } from '@/lib/useResource';

const FILTERS = [
  ['todos', 'Todos'],
  ['verificados', 'Verificados'],
  ['restringidos', 'Restringidos'],
] as const;

/** Búsqueda de cuentas (d-adm-usuarios): sin teléfono, correo ni mensajes. */
export default function Accounts() {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<AccountFilter>('todos');
  const params = new URLSearchParams({ q: q.trim(), filter });
  const { data, error } = useResource(
    () => api<StaffAccount[]>('GET', `people/accounts?${params}`),
    [params.toString()],
  );
  return (
    <Page title="Usuarios">
      <div className="row">
        <input
          className="search"
          type="search"
          aria-label="Buscar por @usuario o identificador"
          placeholder="Buscar por @usuario o identificador"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <span className="sp" />
        <Chips options={FILTERS} value={filter} onChange={setFilter} />
      </div>
      {!data ? (
        <Loading error={error} />
      ) : (
        <Table head={['Usuario', 'Estado', 'Verificación', 'Alta', 'Denuncias', 'Acción']}>
          {data.map((a) => (
            <tr key={a.id}>
              <td>{a.username ? `@${a.username}` : a.id}</td>
              <td>
                <Badge tone={a.status === 'activa' ? undefined : 'danger'}>
                  {ACCOUNT_STATUS[a.status]}
                </Badge>
              </td>
              <td>{VERIFICATION[a.verification]}</td>
              <td>{formatDate(a.createdAt)}</td>
              <td>{a.reports}</td>
              <td>
                <Link className="btn btn--secondary btn--sm" href={`/usuarios/${a.id}`}>
                  Abrir
                </Link>
              </td>
            </tr>
          ))}
        </Table>
      )}
      <p className="t-body-sm mut">
        No se muestran teléfono, correo ni mensajes. Para verlos hace falta un caso abierto y una
        aprobación.
      </p>
    </Page>
  );
}
