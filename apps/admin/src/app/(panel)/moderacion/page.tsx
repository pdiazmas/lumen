'use client';
import {
  ModerationOriginSchema,
  type ModerationCase,
  type ModerationQueue,
  type OpenAppeal,
} from '@lumen/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Chips, Loaded, Page, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { DETECTION, ORIGIN, REASON, formatMinutes, minutesSince, reports } from '@/lib/text';
import { useResource } from '@/lib/useResource';

const FILTERS = [
  ['todas', 'Todas'],
  ...Object.entries(ORIGIN),
  ['reclamaciones', 'Reclamaciones'],
] as [string, string][];

function CaseRow({ item, since }: { item: ModerationCase; since: string }) {
  return (
    <tr>
      <td>
        {item.ref} {item.urgent ? <Badge tone="danger">Urgente</Badge> : null}
      </td>
      <td>{REASON[item.reason]}</td>
      <td>{ORIGIN[item.origin]}</td>
      <td>
        {DETECTION[item.detection]}
        {item.reports > 1 ? ` · ${reports(item.reports)}` : ''}
      </td>
      <td>{formatMinutes(minutesSince(since))}</td>
      <td>
        <Link
          className="btn btn--secondary btn--sm"
          href={`/moderacion/${item.id}`}
          aria-label={`Revisar ${item.ref}`}
        >
          Revisar
        </Link>
      </td>
    </tr>
  );
}

const HEAD = ['Caso', 'Motivo', 'Pilar', 'Detección', 'Espera', 'Acción'];

function Queue({ origin }: { origin: string }) {
  const query = ModerationOriginSchema.safeParse(origin).success ? `?origin=${origin}` : '';
  const queue = useResource(() => api<ModerationQueue>('GET', `moderation/cases${query}`), [query]);
  return (
    <Loaded resource={queue}>
      {({ cases, total }) => (
        <>
          <p className="mut" role="status">
            {total > cases.length ? `${cases.length} de ${total} abiertos` : `${total} abiertos`}
          </p>
          <Table label="Casos abiertos" head={HEAD} empty="No hay casos abiertos aquí.">
            {cases.map((c) => (
              <CaseRow key={c.id} item={c} since={c.openedAt} />
            ))}
          </Table>
        </>
      )}
    </Loaded>
  );
}

function Appeals() {
  const appeals = useResource(() => api<OpenAppeal[]>('GET', 'moderation/appeals'), []);
  return (
    <Loaded resource={appeals}>
      {(list) => (
        <Table label="Reclamaciones" head={HEAD} empty="No hay reclamaciones por resolver.">
          {list.map((a) => (
            <CaseRow key={a.id} item={a.case} since={a.createdAt} />
          ))}
        </Table>
      )}
    </Loaded>
  );
}

/** Cola única de moderación (d-adm-moderacion): lo urgente primero. */
export default function ModerationPage() {
  const [filter, setFilter] = useState('todas');
  return (
    <Page title="Moderación">
      <Chips label="Qué casos ver" options={FILTERS} value={filter} onChange={setFilter} />
      {filter === 'reclamaciones' ? <Appeals /> : <Queue origin={filter} />}
    </Page>
  );
}
