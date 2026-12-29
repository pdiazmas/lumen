import { StatusText, Text } from '@lumen/ui';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform } from 'react-native';
import { approvalsApi } from '@/api/approvals';
import { useFocusedResource } from '@/api/useFocusedResource';
import { LinkBrowser } from '@/features/access/LinkBrowser';
import { PendingApproval } from '@/features/access/PendingApproval';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';

/** Quien está aquí espera algo que acaba de pedir en el ordenador. */
const POLL_MS = 4_000;

function Approvals() {
  const { t } = useTranslation();
  const { data, failed, reload } = useFocusedResource(approvalsApi.pending);
  const [done, setDone] = useState<'linked' | 'approved' | 'rejected' | null>(null);
  useFocusEffect(
    useCallback(() => {
      const timer = setInterval(() => void reload(), POLL_MS);
      return () => clearInterval(timer);
    }, [reload]),
  );
  return (
    <Screen
      failed={failed && !data}
      loading={!data && !failed}
      onRefresh={reload}
      header={<ScreenHeader title={t('approve.title')} leading={<BackButton />} />}
    >
      <StatusText tone="inkMuted" message={done && t(`approve.done.${done}`)} />
      {data?.map((approval) => (
        <PendingApproval
          key={approval.id}
          approval={approval}
          onDecided={(approved) => {
            setDone(approved ? 'approved' : 'rejected');
            void reload();
          }}
        />
      ))}
      {data?.length === 0 ? <Text tone="inkMuted">{t('approve.nothing')}</Text> : null}
      <ListSection title={t('approve.link')}>
        <LinkBrowser onLinked={() => setDone('linked')} />
      </ListSection>
    </Screen>
  );
}

/** El móvil como autenticador (D-290): lo que piden los navegadores se aprueba aquí. */
export default function Aprobar() {
  const { t } = useTranslation();
  if (Platform.OS !== 'web') return <Approvals />;
  return (
    <Screen header={<ScreenHeader title={t('approve.title')} leading={<BackButton />} />}>
      <Text tone="inkMuted">{t('approve.onlyPhone')}</Text>
    </Screen>
  );
}
