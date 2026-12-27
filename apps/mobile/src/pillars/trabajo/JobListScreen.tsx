import type { JobList } from '@lumen/contracts';
import { EmptyState, type IconName } from '@lumen/ui';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { JobRows } from './JobRow';

/** Pantalla de detalle que solo enseña una lista de ofertas, o por qué está vacía. */
export function JobListScreen({
  title,
  load,
  empty,
}: {
  title: string;
  /** Tiene que ser estable entre pintados (`useCallback`). */
  load: () => Promise<JobList>;
  empty: { icon: IconName; title: string; text: string };
}) {
  const { data, failed, reload } = useResource(load);
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      header={<ScreenHeader title={title} leading={<BackButton />} />}
    >
      {data && !data.jobs.length ? <EmptyState {...empty} /> : null}
      <JobRows jobs={data?.jobs ?? []} />
    </Screen>
  );
}
