import { Button, ListItem, SecurityAlert, Text, TextField } from '@lumen/ui';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/client';
import { privacyApi } from '@/api/privacy';
import { useMessaging } from '@/messaging/state';
import { hasPlans, compiledPillars } from '@/pillars/registry';
import TrabajoBeforeLeaving from '@/pillars/trabajo/BeforeLeaving';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useConfirmedAction } from '@/shell/useConfirmedAction';
import { useSession } from '@/state/session';

/** Pilares que conservan algo, ya sin datos de quién era (docs/RETENCION.md). */
const KEEPERS = ['banco', 'comida', 'tienda', 'trabajo'] as const;

/** Borrar mi cuenta (m-nuc-borrar-cuenta, NUC-17): hay que escribir la palabra de confirmación. */
export default function BorrarCuenta() {
  const { t } = useTranslation();
  const word = t('privacy.confirmWord');
  const kept = KEEPERS.filter((pillar) => compiledPillars().includes(pillar));
  const [typed, setTyped] = useState('');
  /** Se ha pedido ya y no se sabe si llegó. */
  const unanswered = useRef(false);
  const closed = useSession((s) => s.account?.status === 'closed');
  const verified = useSession((s) => s.account?.verified);
  const { run, busy, error, sheet } = useConfirmedAction(
    async () => {
      // Si la baja no sale, solo hay una persona más que administra.
      await useMessaging
        .getState()
        .runtime?.handOverGroups()
        .catch(() => undefined);
      await privacyApi.deleteAccount().catch((error: unknown) => {
        const code = error instanceof ApiError ? error.code : null;
        // Se borró a la primera y lo que se perdió fue la respuesta: ya no hay cuenta que valga.
        if (code !== 'UNAUTHENTICATED' || !unanswered.current) {
          unanswered.current ||= code === 'NETWORK';
          throw error;
        }
      });
      await useSession.getState().signOut();
      router.replace({ pathname: '/', params: { baja: '1' } });
    },
    { FORBIDDEN: 'privacy.recoveryOpen' },
  );

  return (
    <Screen
      header={<ScreenHeader title={t('privacy.delete')} leading={<BackButton />} />}
      footer={
        <>
          <Button
            label={t('privacy.delete')}
            variant="danger"
            block
            disabled={typed.trim().toUpperCase() !== word}
            loading={busy}
            onPress={() => void run()}
          />
          <Button
            label={t('privacy.cancel')}
            variant="secondary"
            block
            onPress={() => router.back()}
          />
        </>
      }
    >
      <SecurityAlert
        tone="danger"
        icon="alerta"
        title={t('privacy.deleteWarn')}
        text={t('privacy.deleteWarnText')}
      />
      {hasPlans() ? <Text tone="inkMuted">{t('privacy.deleteSubscriptions')}</Text> : null}
      {closed ? (
        <SecurityAlert
          tone="warning"
          title={t('closed.deleteTitle')}
          text={t('closed.deleteText')}
        />
      ) : null}
      {kept.includes('trabajo') && verified ? <TrabajoBeforeLeaving /> : null}
      {kept.includes('tienda') ? <Text tone="inkMuted">{t('privacy.openPurchases')}</Text> : null}
      {kept.includes('banco') ? (
        <ListItem
          icon="banco"
          title={t('banco.cashOut.title')}
          subtitle={t('privacy.balanceRemaining')}
          fullText
          chevron
          last
          onPress={() => router.push('/banco/sacar')}
        />
      ) : null}
      {kept.length ? (
        <ListSection title={t('privacy.beforeDelete')}>
          {kept.map((pillar, i) => (
            <ListItem
              key={pillar}
              icon={pillar}
              title={t(`privacy.kept.${pillar}`)}
              last={i === kept.length - 1}
            />
          ))}
          <Text variant="bodySm" tone="inkMuted">
            {t('privacy.beforeDeleteNote')}
          </Text>
        </ListSection>
      ) : null}
      <TextField
        label={t('privacy.confirmLabel', { word })}
        value={typed}
        onChangeText={setTyped}
        placeholder={word}
        autoCapitalize="characters"
        autoCorrect={false}
        error={error ?? undefined}
      />
      {sheet}
    </Screen>
  );
}
