import type { JobCard } from '@lumen/contracts';
import { EmptyState, type IconName } from '@lumen/ui';
import { usePathname } from 'expo-router';
import { useFocusedList } from '@/api/useFocusedList';
import { BackButton } from '@/shell/BackButton';
import { LoadMore } from '@/shell/LoadMore';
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
  load: (after?: string) => Promise<{ items: JobCard[]; next?: string }>;
  empty: { icon: IconName; title: string; text: string };
}) {
  const list = useFocusedList(load);
  const { items, failed, missing, reload } = list;
  const path = usePathname();
  const unverified = useNeedsVerification(missing);
  if (unverified) return <VerifyWork title={title} back={path} />;
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !items}
      stale={failed && Boolean(items)}
      loading={!items && !failed}
      missing={missing}
      header={<ScreenHeader title={title} leading={<BackButton />} />}
    >
      {items && !items.length ? <EmptyState {...empty} /> : null}
      <JobRows jobs={items ?? []} />
      <LoadMore {...list} />
    </Screen>
  );
}
