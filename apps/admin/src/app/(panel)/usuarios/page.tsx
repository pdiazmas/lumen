'use client';
import { ACCOUNTS_PAGE, type StaffAccount } from '@lumen/contracts';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Badge, Chips, Loaded, Page, SearchForm, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { ACCOUNT_STATUS, VERIFICATION, formatDate, personName, standing } from '@/lib/text';
import { useResource } from '@/lib/useResource';

const FILTERS = [
  ['todos', 'Todos'],
  ['verificados', 'Verificados'],
  ['restringidos', 'Restringidos'],
] as const;

/** Búsqueda de cuentas (d-adm-usuarios): sin teléfono, correo ni mensajes. */
export default function Accounts() {
  const router = useRouter();
  const asked = useSearchParams();
  const q = asked.get('q') ?? '';
  const [filter] = FILTERS.find(([key]) => key === asked.get('filter')) ?? FILTERS[0];
  const params = new URLSearchParams({ q, filter }).toString();
  // En la dirección, para encontrar la misma lista al volver de una ficha.
  const show = (change: { q?: string; filter?: string }) =>
    router.replace(`/usuarios?${new URLSearchParams({ q, filter, ...change })}`);
  const accounts = useResource(
    () => api<StaffAccount[]>('GET', `people/accounts?${params}`),
    [params],
  );
  return (
    <Page title="Usuarios">
      <div className="row">
        <SearchForm
          label="Buscar por @usuario o identificador"
          initial={q}
          onSearch={(text) => show({ q: text })}
        />
        <span className="sp" />
        <Chips
          label="Qué cuentas ver"
          options={FILTERS}
          value={filter}
          onChange={(key) => show({ filter: key })}
        />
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
              head={['Usuario', 'Estado', 'Verificación', 'Alta', 'Moderación', 'Acción']}
              empty="No hay nadie que coincida."
            >
              {list.map((a) => (
                <tr key={a.id}>
                  <td className="free">{personName(a.username, a.id)}</td>
                  <td>
                    <Badge tone={a.status === 'activa' ? undefined : 'danger'}>
                      {ACCOUNT_STATUS[a.status]}
                    </Badge>
                  </td>
                  <td>{VERIFICATION[a.verification]}</td>
                  <td className="fix">{formatDate(a.createdAt)}</td>
                  <td>{standing(a)}</td>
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
