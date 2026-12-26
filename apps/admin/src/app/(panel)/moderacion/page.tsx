'use client';
import {
  ModerationOriginSchema,
  type ModerationCase,
  type ModerationQueue,
  type OpenAppeal,
  type QueuedCase,
  type ResolvedCase,
} from '@lumen/contracts';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { CaseLookup, useReopen } from '@/components/CaseLookup';
import { Badge, Button, Chips, ConfirmButton, Loaded, Page, Result, Table } from '@/components/ui';
import { api } from '@/lib/api';
import {
  ACTION,
  DETECTION,
  ORIGIN,
  REASON,
  counted,
  formatDateTime,
  formatMinutes,
  minutesSince,
  reports,
} from '@/lib/text';
import { useAction } from '@/lib/useAction';
import { useResource, type Resource } from '@/lib/useResource';

const FILTERS = [
  ['todas', 'Todas'],
  ...Object.entries(ORIGIN),
  ['reclamaciones', 'Reclamaciones'],
  ['decididos', 'Últimos decididos'],
] as [string, string][];

function CaseRow({
  item,
  since,
  mine = true,
  origin,
}: {
  item: ModerationCase;
  since: string;
  mine?: boolean;
  origin?: string;
}) {
  return (
    <tr>
      <td className="fix">
        {item.ref} {item.urgent ? <Badge tone="danger">Urgente</Badge> : null}
      </td>
      <td>
        {REASON[item.reason]}
        {mine ? null : <p className="mut">Lo decide otra persona</p>}
      </td>
      <td>{ORIGIN[item.origin]}</td>
      <td>
        {DETECTION[item.detection]}
        {item.reports > 1 ? ` · ${reports(item.reports)}` : ''}
      </td>
      <td className="fix">{formatMinutes(minutesSince(since))}</td>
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

function CaseTable({
  label,
  cases,
  origin,
}: {
  label: string;
  cases: (ModerationCase & Partial<QueuedCase>)[];
  origin?: string;
}) {
  return (
    <Table label={label} head={HEAD} empty="No hay casos abiertos aquí.">
      {cases.map((c) => (
        <CaseRow key={c.id} item={c} since={c.openedAt} mine={c.mine} origin={origin} />
      ))}
    </Table>
  );
}

function Queue({ origin }: { origin?: string }) {
  const page = (after?: string) => {
    const query = new URLSearchParams({ ...(origin && { origin }), ...(after && { after }) });
    return api<ModerationQueue>('GET', `moderation/cases${query.size ? `?${query}` : ''}`);
  };
  const [more, setMore] = useState<ModerationQueue[]>([]);
  // Las dos listas a la vez: si una llega después, mueve la otra bajo el ratón (VIS-06).
  const queue = useResource(
    () => Promise.all([page(), api<ModerationCase[]>('GET', 'moderation/cases/closings')]),
    [origin],
  );
  const { result, run } = useAction();
  return (
    <Loaded resource={queue}>
      {([first, held]) => {
        const pages = [first, ...more];
        const { total, next } = pages.at(-1)!;
        // Uno que se ha vuelto urgente entre dos páginas puede salir en las dos.
        const cases = [...new Map(pages.flatMap((p) => p.cases).map((c) => [c.id, c])).values()];
        const closings = held.filter((c) => !origin || c.origin === origin);
        return (
          <>
            {/* Van delante: la cuenta ya está restringida mientras esperan (SEG-56). */}
            {closings.length > 0 ? (
              <section className="card" aria-label="Cierres por aprobar">
                <h2>Cierres por aprobar</h2>
                <CaseTable label="Cierres por aprobar" cases={closings} origin={origin} />
              </section>
            ) : null}
            <p className="mut" role="status">
              {next ? `${cases.length} de ${total} abiertos` : `${total} abiertos`}
            </p>
            <CaseTable label="Casos abiertos" cases={cases} origin={origin} />
            {next ? (
              <Button
                small
                variant="secondary"
                onClick={() =>
                  run(async () => {
                    const following = await page(next);
                    setMore([...more, following]);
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
  const list = useResource(() => api<ResolvedCase[]>('GET', 'moderation/cases/resolved'), []);
  const { result, run } = useAction(list.reload);
  const reopen = useReopen(run);
  return (
    <>
      <Loaded resource={list}>
        {(cases) => (
          <Table
            label="Últimos decididos"
            head={['Caso', 'Motivo', 'Pilar', 'Decisión', 'Cuándo', 'Quién', 'Acción']}
            empty="Aún no hay casos decididos."
          >
            {cases.map((c) => (
              <tr key={c.id}>
                <td className="fix">
                  <Link href={`/moderacion/${c.id}?ver=decididos`}>{c.ref}</Link>
                </td>
                <td>{REASON[c.reason]}</td>
                <td>{ORIGIN[c.origin]}</td>
                <td>{ACTION[c.action]}</td>
                <td className="fix">{formatDateTime(c.decidedAt)}</td>
                <td>{c.by.join(' y ') || '—'}</td>
                <td>
                  <ConfirmButton
                    small
                    variant="secondary"
                    label="Reabrir"
                    about={c.ref}
                    confirm={`Devolver ${c.ref} a la cola`}
                    onConfirm={() => reopen(`moderation/cases/${c.id}`)}
                  />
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

function Appeals({ appeals }: { appeals: Resource<OpenAppeal[]> }) {
  return (
    <Loaded resource={appeals}>
      {(list) => (
        <Table label="Reclamaciones" head={HEAD} empty="No hay reclamaciones por resolver.">
          {list.map((a) => (
            <CaseRow
              key={a.id}
              item={a.case}
              since={a.createdAt}
              mine={a.mine}
              origin="reclamaciones"
            />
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
  const appeals = useResource(() => api<OpenAppeal[]>('GET', 'moderation/appeals'), []);
  // Sin el número nadie sabía que había reclamaciones esperando (JOR-05).
  const options = FILTERS.map(([key, name]): [string, string] => [
    key,
    key === 'reclamaciones' ? counted(name, appeals.data) : name,
  ]);
  return (
    <Page title="Moderación">
      <CaseLookup letter="M" api="moderation" page="/moderacion" />
      <Chips label="Qué casos ver" options={options} value={filter} onChange={setFilter} />
      {filter === 'reclamaciones' ? (
        <Appeals appeals={appeals} />
      ) : filter === 'decididos' ? (
        <Decided />
      ) : (
        <Queue key={filter} origin={origin} />
      )}
    </Page>
  );
}
