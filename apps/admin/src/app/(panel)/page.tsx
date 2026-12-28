'use client';
import type {
  AccessGrantList,
  AnalyticsCount,
  QueueName,
  QueueStats,
  StaffPermission,
} from '@lumen/contracts';
import Link from 'next/link';
import { can, useStaffSession } from '@/components/Shell';
import { Badge, Loaded, Page, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { ORIGIN, QUEUE, USAGE_EVENT, formatMinutes } from '@/lib/text';
import { useResource } from '@/lib/useResource';

const TILE: Record<QueueName, string> = {
  kyc: 'KYC en cola',
  moderation: 'Denuncias abiertas',
  fraud: 'Alertas de fraude',
  support: 'Casos de soporte',
};

/** Dónde se trabaja cada cola y con qué permiso. La de fraude aún no existe. */
const PLACE: Partial<Record<QueueName, { href: string; permission: StaffPermission }>> = {
  kyc: { href: '/verificacion', permission: 'kyc' },
  moderation: { href: '/moderacion', permission: 'moderation' },
  support: { href: '/soporte', permission: 'support' },
};

function Tile({ label, count, href }: { label: string; count: number | null; href?: string }) {
  const content = (
    <>
      <span className="t-body-sm mut">{label}</span>
      <strong>{count ?? '—'}</strong>
    </>
  );
  return href ? (
    <Link className="tile" href={href}>
      {content}
    </Link>
  ) : (
    <div className="tile">{content}</div>
  );
}

/** Quien lo pide espera delante de la pantalla, y nadie más se entera (JOR-03). */
function WaitingAccess() {
  const { data } = useResource(() => api<AccessGrantList>('GET', 'people/access'), []);
  return data?.pending.length ? (
    <Tile label="Accesos por aprobar" count={data.pending.length} href="/accesos" />
  ) : null;
}

/** Estado frente al objetivo de respuesta de la cola (d-adm-resumen). */
export function QueueBadge({ queue }: { queue: QueueStats }) {
  if (!queue.available) return <Badge>No disponible aún</Badge>;
  const ratio = (queue.oldestMinutes ?? 0) / queue.targetMinutes;
  if (ratio >= 1) return <Badge tone="danger">Fuera de plazo</Badge>;
  if (ratio >= 0.6) return <Badge tone="warning">Cerca del límite</Badge>;
  return <Badge tone="success">En plazo</Badge>;
}

/** Suma los días: una fila por evento, pilar y destino. */
function weekTotals(counts: AnalyticsCount[]) {
  const totals = new Map<string, AnalyticsCount>();
  for (const c of counts) {
    const key = `${c.name}|${c.area}|${c.to ?? ''}`;
    const total = totals.get(key);
    totals.set(key, total ? { ...total, count: total.count + c.count } : c);
  }
  return [...totals.values()].sort((a, b) => b.count - a.count);
}

/** Uso de la última semana, solo de quien aceptó la analítica (TRV-12). */
function Usage() {
  const { data } = useResource(() => api<AnalyticsCount[]>('GET', 'platform/usage'), []);
  if (!data?.length) return null;
  return (
    <>
      <h2 className="t-title-sm">Uso en los últimos 7 días</h2>
      <Table label="Uso" head={['Evento', 'Pilar', 'Hacia', 'Veces']}>
        {weekTotals(data).map((c) => (
          <tr key={`${c.name}|${c.area}|${c.to ?? ''}`}>
            <td>{USAGE_EVENT[c.name]}</td>
            <td>{ORIGIN[c.area]}</td>
            <td>{c.to ? ORIGIN[c.to] : '—'}</td>
            <td>{c.count}</td>
          </tr>
        ))}
      </Table>
    </>
  );
}

export default function Summary() {
  const session = useStaffSession();
  const placeOf = (queue: QueueName) => {
    const place = PLACE[queue];
    return place && can(session, place.permission) ? place.href : undefined;
  };
  const queues = useResource(() => api<QueueStats[]>('GET', 'platform/summary'), []);
  return (
    <Page title="Resumen">
      <Loaded resource={queues}>
        {(data) => (
          <>
            <div className="grid">
              {can(session, 'access') ? <WaitingAccess /> : null}
              {data.map((q) => (
                <Tile
                  key={q.queue}
                  label={TILE[q.queue]}
                  count={q.available ? q.pending : null}
                  href={placeOf(q.queue)}
                />
              ))}
            </div>
            <Table label="Colas" head={['Cola', 'Pendientes', 'Más antiguo', 'Objetivo', 'Estado']}>
              {data.map((q) => (
                <tr key={q.queue}>
                  <td>{QUEUE[q.queue]}</td>
                  <td>{q.available ? q.pending : '—'}</td>
                  <td>{q.oldestMinutes === null ? '—' : formatMinutes(q.oldestMinutes)}</td>
                  <td className="fix">{formatMinutes(q.targetMinutes)}</td>
                  <td>
                    <QueueBadge queue={q} />
                  </td>
                </tr>
              ))}
            </Table>
          </>
        )}
      </Loaded>
      <Usage />
    </Page>
  );
}
