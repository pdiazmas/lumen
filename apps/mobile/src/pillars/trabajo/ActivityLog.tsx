import type { CompanyActivity } from '@lumen/contracts';
import { Button, ListItem, Sheet } from '@lumen/ui';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { usePaged } from '@/api/usePaged';
import { ListSection } from '@/shell/ListSection';
import { LoadError } from '@/shell/LoadError';
import { LoadMore } from '@/shell/LoadMore';
import { Loading } from '@/shell/Loading';
import { useFormatDate } from '@/shell/useFormatDate';
import { trabajoApi } from './api';

const LATEST = 8;

function Entries({ entries }: { entries: CompanyActivity[] }) {
  const { t } = useTranslation();
  const date = useFormatDate({ dateStyle: 'medium', timeStyle: 'short' });
  return (
    <View>
      {entries.map((entry, i) => (
        <ListItem
          key={entry.id}
          title={t(`trabajo.action.${entry.action}`, { subject: entry.subject }).trim()}
          subtitle={[
            entry.changed?.map((part) => t(`trabajo.changed.${part}`)).join(', '),
            entry.actorName,
            date(entry.at),
          ]
            .filter(Boolean)
            .join(' · ')}
          last={i === entries.length - 1}
        />
      ))}
    </View>
  );
}

function WholeLog({ companyId, onClose }: { companyId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const log = usePaged(
    useCallback(
      async (cursor) => {
        const page = await trabajoApi.activity(companyId, cursor ?? undefined);
        return { items: page.activity, next: page.next ?? null };
      },
      [companyId],
    ),
  );
  return (
    <Sheet visible title={t('trabajo.activity')} onClose={onClose}>
      {log.failed ? <LoadError onRetry={log.reload} /> : null}
      {log.loaded || log.failed ? null : <Loading />}
      <Entries entries={log.items} />
      <LoadMore {...log} />
    </Sheet>
  );
}

/** Quién hizo qué en la empresa (EMP-08): lo último en el panel y, si se pide, todo. */
export function ActivityLog({
  companyId,
  entries,
}: {
  companyId: string;
  entries: CompanyActivity[];
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  if (!entries.length) return null;
  return (
    <ListSection
      title={t('trabajo.activity')}
      action={
        entries.length > LATEST ? (
          <Button
            label={t('trabajo.allActivity')}
            variant="ghost"
            small
            onPress={() => setOpen(true)}
          />
        ) : undefined
      }
    >
      <Entries entries={entries.slice(0, LATEST)} />
      {open ? <WholeLog companyId={companyId} onClose={() => setOpen(false)} /> : null}
    </ListSection>
  );
}
