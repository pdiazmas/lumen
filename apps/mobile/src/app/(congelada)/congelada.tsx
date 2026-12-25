import type { Session } from '@lumen/contracts';
import { Button, ListItem, SecurityAlert, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { accountApi } from '@/api/identity';
import { signOutHere } from '@/api/signOutHere';
import { useResource } from '@/api/useResource';
import { compiledPillars } from '@/pillars/registry';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { useSession } from '@/state/session';

/** Cuenta congelada (m-nuc-congelada, NUC-25): estado y salida para reactivarla. */
export default function Congelada() {
  const { t } = useTranslation();
  const account = useSession((s) => s.account);
  const date = useFormatDate({ dateStyle: 'medium', timeStyle: 'short' });
  const load = useCallback(() => accountApi.sessions(), []);
  const { data: sessions } = useResource<Session[]>(load);
  const bank = compiledPillars().includes('banco');
  const [leaving, setLeaving] = useState(false);
  const status: [string, string][] = [
    ...(bank
      ? [
          [t('safety.cards'), t('safety.cardsValue')] as [string, string],
          [t('safety.payments'), t('safety.paymentsValue')] as [string, string],
        ]
      : []),
    [t('safety.sessions'), t('safety.sessionsValue', { count: sessions?.length ?? 1 })],
  ];

  return (
    <Screen
      header={<ScreenHeader title={t('safety.frozenTitle')} />}
      footer={
        <>
          <Button
            label={t('safety.reactivateTitle')}
            block
            onPress={() => router.push('/reactivar')}
          />
          <Button
            label={t('settings.signOut')}
            variant="ghost"
            block
            onPress={() => setLeaving(true)}
          />
        </>
      }
    >
      <SecurityAlert
        tone="danger"
        icon="candado"
        title={t('safety.frozenAlert')}
        text={t(bank ? 'safety.frozenText' : 'safety.frozenTextCore', {
          date: account?.frozenAt ? date(account.frozenAt) : '',
        })}
      />
      <ListSection title={t('safety.state')}>
        {status.map(([title, value], i) => (
          <ListItem
            key={title}
            title={title}
            trailing={<Text tone="inkMuted">{value}</Text>}
            last={i === status.length - 1}
          />
        ))}
      </ListSection>
      {leaving ? (
        <ConfirmSheet
          title={t('settings.signOut')}
          text={t('safety.frozenSignOut')}
          onConfirm={signOutHere}
          onClose={() => setLeaving(false)}
        />
      ) : null}
    </Screen>
  );
}
