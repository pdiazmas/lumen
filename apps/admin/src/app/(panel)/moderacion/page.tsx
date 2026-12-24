'use client';
import type { ModerationCase, ModerationOrigin } from '@lumen/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Chips, Loading, Page, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { DETECTION, ORIGIN, REASON, formatMinutes, minutesSince } from '@/lib/text';
import { useResource } from '@/lib/useResource';

type Filter = ModerationOrigin | 'todas' | 'reclamaciones';

const FILTERS: readonly (readonly [Filter, string])[] = [
  ['todas', 'Todas'],
  ['social', 'Social'],
  ['citas', 'Citas'],
  ['nucleo', 'Mensajes'],
  ['trabajo', 'Trabajo'],
  ['comida', 'Comida'],
  ['reclamaciones', 'Reclamaciones'],
];

const path = (filter: Filter) =>
  filter === 'reclamaciones'
    ? 'moderation/appeals'
    : filter === 'todas'
      ? 'moderation/cases'
      : `moderation/cases?origin=${filter}`;

/** Cola única de moderación (d-adm-moderacion): lo urgente primero. */
export default function ModerationQueue() {
  const [filter, setFilter] = useState<Filter>('todas');
  const { data, error } = useResource(() => api<ModerationCase[]>('GET', path(filter)), [filter]);
  return (
    <Page title="Moderación">
      <div className="row">
        <Chips options={FILTERS} value={filter} onChange={setFilter} />
        <span className="sp" />
        {data ? <Badge>{data.length} abiertas</Badge> : null}
      </div>
      {!data ? (
        <Loading error={error} />
      ) : (
        <Table head={['Caso', 'Motivo', 'Pilar', 'Detección', 'Antigüedad', 'Acción']}>
          {data.map((c) => (
            <tr key={c.id}>
              <td>
                {c.ref} {c.urgent ? <Badge tone="danger">Urgente</Badge> : null}
              </td>
              <td>{REASON[c.reason]}</td>
              <td>{ORIGIN[c.origin]}</td>
              <td>
                {DETECTION[c.detection]}
                {c.reports > 1 ? ` · ${c.reports} denuncias` : ''}
              </td>
              <td>{formatMinutes(minutesSince(c.openedAt))}</td>
              <td>
                <Link className="btn btn--secondary btn--sm" href={`/moderacion/${c.id}`}>
                  Revisar
                </Link>
              </td>
            </tr>
          ))}
        </Table>
      )}
    </Page>
  );
}
