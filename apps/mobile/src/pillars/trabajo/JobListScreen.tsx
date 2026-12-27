import type { JobList } from '@lumen/contracts';
import { EmptyState, type IconName } from '@lumen/ui';
import { usePathname } from 'expo-router';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useNeedsVerification } from '@/shell/VerifyFirst';
import { JobRows } from './JobRow';
import { VerifyWork } from './VerifyWork';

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
  const { data, failed, missing, reload } = useResource(load);
  const path = usePathname();
  const unverified = useNeedsVerification(missing);
  if (unverified) return <VerifyWork title={title} back={path} />;
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      missing={missing}
      header={<ScreenHeader title={title} leading={<BackButton />} />}
    >
      {data && !data.jobs.length ? <EmptyState {...empty} /> : null}
      <JobRows jobs={data?.jobs ?? []} />
    </Screen>
  );
}
