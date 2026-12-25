'use client';
import { CaseNumberSchema } from '@lumen/contracts';
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { Button, Loaded, Result, SearchForm } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction, type RunAction } from '@/lib/useAction';
import { isForbidden, type Resource } from '@/lib/useResource';

/** Abre un caso por el número que da quien escribe: M-12 o S-3. */
export function CaseLookup({
  letter,
  api: path,
  page,
}: {
  letter: 'M' | 'S';
  api: string;
  page: string;
}) {
  const router = useRouter();
  const { result, run } = useAction();
  const open = async (text: string) => {
    const n = text.replace(new RegExp(`^${letter}-?`, 'i'), '');
    await run(
      async () => {
        const known = CaseNumberSchema.safeParse({ n });
        const id = known.success
          ? (await api<{ id: string }>('GET', `${path}/cases/numbered?n=${known.data.n}`)).id
          : null;
        if (id) router.push(`${page}/${id}`);
      },
      `Buscando ${letter}-${n}…`,
      { NOT_FOUND: `No hay ningún caso ${letter}-${n}.` },
    );
  };
  return (
    <>
      <SearchForm label={`Número de caso (${letter}-12)`} onSearch={open} />
      {result?.tone === 'danger' ? <Result value={result} /> : null}
    </>
  );
}

/**
 * Devuelve a la cola un caso cerrado por error. Si ya había otro abierto de lo mismo, es ese el que
 * queda y se va a él.
 */
export function useReopen(run: RunAction) {
  const router = useRouter();
  return (path: string, done = 'Caso reabierto.') =>
    run(async () => {
      const open = await api<{ id: string } | undefined>('POST', `${path}/reopen`);
      if (open && !path.endsWith(open.id)) router.push(`/moderacion/${open.id}`);
    }, done);
}

/** Tras acabar con un caso, el siguiente de la misma cola. */
export function NextCase({ find }: { find: () => Promise<string> }) {
  const router = useRouter();
  const { result, run } = useAction();
  return (
    <div className="row">
      <Button
        small
        variant="solid"
        onClick={() => run(async () => router.push(await find()), 'Abriendo el siguiente caso…')}
      >
        Siguiente caso
      </Button>
      {result?.tone === 'danger' ? <Result value={result} /> : null}
    </div>
  );
}

/** Reabrir, desde la ficha o desde la lista. */
export function Reopen({ path, label, run }: { path: string; label: string; run: RunAction }) {
  const reopen = useReopen(run);
  return (
    <Button small variant="secondary" onClick={() => reopen(path)} aria-label={`Reabrir ${label}`}>
      Reabrir
    </Button>
  );
}

/**
 * Un caso cerrado cuyo acceso temporal ya acabó: no se puede leer, pero sí devolver a la cola si se
 * cerró por error (PAN-01).
 */
function ClosedCase({ path, reload }: { path: string; reload: () => void }) {
  const { result, run } = useAction(reload);
  return (
    <section className="card" aria-label="Caso cerrado">
      <h2>Este caso está cerrado</h2>
      <p className="mut">
        El acceso a sus datos acaba al cerrarlo. Si se cerró por error, reábrelo y podrás verlo.
      </p>
      <div className="row">
        <Reopen path={path} label="el caso" run={run} />
      </div>
      <Result value={result} />
    </section>
  );
}

/** Pinta un caso, o cómo reabrirlo si ya está cerrado y no se puede ver. */
export function CaseLoaded<T>({
  resource,
  path,
  children,
}: {
  resource: Resource<T>;
  path: string;
  children: (data: T) => ReactNode;
}) {
  return isForbidden(resource.error) ? (
    <ClosedCase path={path} reload={resource.reload} />
  ) : (
    <Loaded resource={resource}>{children}</Loaded>
  );
}
