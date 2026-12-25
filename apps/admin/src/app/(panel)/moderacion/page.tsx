'use client';
import {
  ModerationOriginSchema,
  type ModerationCase,
  type ModerationQueue,
  type OpenAppeal,
} from '@lumen/contracts';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { CaseLookup, Reopen } from '@/components/CaseLookup';
import { Badge, Button, Chips, Loaded, Page, Result, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { DETECTION, ORIGIN, REASON, formatMinutes, minutesSince, reports } from '@/lib/text';
import { useAction } from '@/lib/useAction';
import { useResource } from '@/lib/useResource';

const FILTERS = [
  ['todas', 'Todas'],
  ...Object.entries(ORIGIN),
  ['reclamaciones', 'Reclamaciones'],
  ['decididos', 'Últimos decididos'],
] as [string, string][];

function CaseRow({
  item,
  since,
  origin,
}: {
  item: ModerationCase;
  since: string;
  origin?: string;
}) {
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
          href={`/moderacion/${item.id}${origin ? `?ver=${origin}` : ''}`}
          aria-label={`Revisar ${item.ref}`}
        >
          Revisar
        </Link>
      </td>
    </tr>
  );
}

const HEAD = ['Caso', 'Motivo', 'Pilar', 'Detección', 'Espera', 'Acción'];

/** Cierres propuestos: van delante de la cola porque la cuenta ya está restringida (SEG-56). */
function Closings() {
  const { data } = useResource(() => api<ModerationCase[]>('GET', 'moderation/cases/closings'), []);
  if (!data?.length) return null;
  return (
    <Table label="Cierres por aprobar" head={HEAD}>
      {data.map((c) => (
        <CaseRow key={c.id} item={c} since={c.openedAt} />
      ))}
    </Table>
  );
}

function Queue({ origin }: { origin?: string }) {
  const page = (after?: string) => {
    const query = new URLSearchParams({ ...(origin && { origin }), ...(after && { after }) });
    return api<ModerationQueue>('GET', `moderation/cases${query.size ? `?${query}` : ''}`);
  };
  const [more, setMore] = useState<ModerationCase[]>([]);
  const queue = useResource(() => page(), [origin]);
  const { result, run } = useAction();
  return (
    <Loaded resource={queue}>
      {({ cases: first, total }) => {
        const cases = [...first, ...more];
        return (
          <>
            <p className="mut" role="status">
              {total > cases.length ? `${cases.length} de ${total} abiertos` : `${total} abiertos`}
            </p>
            <Table label="Casos abiertos" head={HEAD} empty="No hay casos abiertos aquí.">
              {cases.map((c) => (
                <CaseRow key={c.id} item={c} since={c.openedAt} origin={origin} />
              ))}
            </Table>
            {total > cases.length ? (
              <Button
                small
                variant="secondary"
                onClick={() =>
                  run(async () => {
                    const next = await page(cases.at(-1)?.id);
                    setMore([...more, ...next.cases]);
                  }, 'Más casos cargados.')
                }
              >
                Ver más
              </Button>
            ) : null}
            <Result value={result} />
          </>
        );
      }}
    </Loaded>
  );
}

/** Los últimos decididos: abrirlos pide un acceso que ya acabó, pero se pueden reabrir. */
function Decided() {
  const list = useResource(() => api<ModerationCase[]>('GET', 'moderation/cases/resolved'), []);
  const { result, run } = useAction(list.reload);
  return (
    <>
      <Loaded resource={list}>
        {(cases) => (
          <Table
            label="Últimos decididos"
            head={['Caso', 'Motivo', 'Pilar', 'Acción']}
            empty="Aún no hay casos decididos."
          >
            {cases.map((c) => (
              <tr key={c.id}>
                <td>{c.ref}</td>
                <td>{REASON[c.reason]}</td>
                <td>{ORIGIN[c.origin]}</td>
                <td>
                  <Reopen path={`moderation/cases/${c.id}`} label={c.ref} run={run} />
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Loaded>
      <Result value={result} />
    </>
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
  const router = useRouter();
  const asked = useSearchParams().get('ver');
  const filter = FILTERS.some(([key]) => key === asked) ? asked! : 'todas';
  const setFilter = (key: string) => router.replace(`/moderacion?ver=${key}`);
  const origin = ModerationOriginSchema.safeParse(filter).data;
  return (
    <Page title="Moderación">
      <CaseLookup letter="M" api="moderation" page="/moderacion" />
      <Chips label="Qué casos ver" options={FILTERS} value={filter} onChange={setFilter} />
      {filter === 'reclamaciones' ? (
        <Appeals />
      ) : filter === 'decididos' ? (
        <Decided />
      ) : (
        <>
          {origin ? null : <Closings />}
          <Queue key={filter} origin={origin} />
        </>
      )}
    </Page>
  );
}
