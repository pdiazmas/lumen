'use client';
import { ACCOUNTS_PAGE, type AccountFilter, type StaffAccount } from '@lumen/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Chips, Loaded, Page, SearchForm, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { ACCOUNT_STATUS, VERIFICATION, formatDate, personName } from '@/lib/text';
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
  const params = new URLSearchParams({ q, filter }).toString();
  const accounts = useResource(
    () => api<StaffAccount[]>('GET', `people/accounts?${params}`),
    [params],
  );
  return (
    <Page title="Usuarios">
      <div className="row">
        <SearchForm label="Buscar por @usuario o identificador" onSearch={setQ} />
        <span className="sp" />
        <Chips label="Qué cuentas ver" options={FILTERS} value={filter} onChange={setFilter} />
      </div>
      <Loaded
        resource={accounts}
        found={({ length }) =>
          length === 0 ? 'Sin resultados' : length === 1 ? '1 cuenta' : `${length} cuentas`
        }
      >
        {(list) => (
          <>
            {list.length === ACCOUNTS_PAGE ? (
              <p className="mut">Se ven las {ACCOUNTS_PAGE} más recientes: busca para ver otras.</p>
            ) : null}
            <Table
              label="Usuarios"
              head={['Usuario', 'Estado', 'Verificación', 'Alta', 'Denuncias', 'Acción']}
              empty="No hay nadie que coincida."
            >
              {list.map((a) => (
                <tr key={a.id}>
                  <td>{personName(a.username, a.id)}</td>
                  <td>
                    <Badge tone={a.status === 'activa' ? undefined : 'danger'}>
                      {ACCOUNT_STATUS[a.status]}
                    </Badge>
                  </td>
                  <td>{VERIFICATION[a.verification]}</td>
                  <td>{formatDate(a.createdAt)}</td>
                  <td>{a.reports}</td>
                  <td>
                    <Link
                      className="btn btn--secondary btn--sm"
                      href={`/usuarios/${a.id}`}
                      aria-label={`Abrir ${personName(a.username, a.id)}`}
                    >
                      Abrir
                    </Link>
                  </td>
                </tr>
              ))}
            </Table>
          </>
        )}
      </Loaded>
      <p className="t-body-sm mut">
        No se muestran teléfono, correo ni mensajes. Para verlos hace falta un caso abierto y una
        aprobación.
      </p>
    </Page>
  );
}
