import { Button, ListItem, SecurityAlert, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { accountApi } from '@/api/identity';
import { refreshAccount } from '@/api/refreshAccount';
import { safetyApi } from '@/api/safety';
import { signOutHere } from '@/api/signOutHere';
import { useFocusedResource } from '@/api/useFocusedResource';
import { RecoveryAlert } from '@/features/access/RecoveryAlert';
import { citasApi } from '@/pillars/citas/api';
import { hasPlans, compiledPillars } from '@/pillars/registry';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { useSession } from '@/state/session';

const loadFrozen = async () => {
  const [sessions, recovery] = await Promise.all([
    accountApi.sessions(),
    safetyApi.pendingRecovery(),
    // Si ya se ha reactivado en otro dispositivo, de aquí se sale a Inicio.
    refreshAccount(),
  ]);
  return { sessions: sessions.length, recovery };
};

/** Cuenta congelada (m-nuc-congelada, NUC-25): estado y salida para reactivarla. */
export default function Congelada() {
  const { t } = useTranslation();
  const account = useSession((s) => s.account);
  const date = useFormatDate({ dateStyle: 'medium', timeStyle: 'short' });
  const { data, reload } = useFocusedResource(loadFrozen);
  const bank = compiledPillars().includes('banco');
  const plans = hasPlans();
  const dating = plans && compiledPillars().includes('citas');
  const [leaving, setLeaving] = useState(false);
  const [leavingPlan, setLeavingPlan] = useState(false);
  const status: [string, string][] = [
    ...(bank
      ? [
          [t('safety.cards'), t('safety.cardsValue')] as [string, string],
          [t('safety.payments'), t('safety.paymentsValue')] as [string, string],
        ]
      : []),
    [t('safety.sessions'), t('safety.sessionsValue', { count: data?.sessions ?? 1 })],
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
      <RecoveryAlert recovery={data?.recovery} onChange={reload} />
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
      <ListSection title={t('support.title')}>
        <ListItem
          icon="escudo-alerta"
          title={t('moderation.mine')}
          chevron
          onPress={() => router.push('/seguridad/denuncias')}
        />
        <ListItem
          icon="chat"
          title={t('support.contact')}
          chevron
          last={!plans}
          onPress={() => router.push('/ayuda')}
        />
        {plans ? (
          <ListItem
            icon="estrella"
            title={t('plus.manage')}
            chevron
            last={!dating}
            onPress={() => router.push('/ajustes/plus')}
          />
        ) : null}
        {dating ? (
          <ListItem
            icon="citas"
            title={t('safety.leaveDating')}
            last
            onPress={() => setLeavingPlan(true)}
          />
        ) : null}
      </ListSection>
      {leavingPlan ? (
        <ConfirmSheet
          title={t('safety.leaveDating')}
          text={t('safety.leaveDatingText')}
          onConfirm={async () => {
            await citasApi.leavePlan();
            setLeavingPlan(false);
          }}
          onClose={() => setLeavingPlan(false)}
        />
      ) : null}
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
