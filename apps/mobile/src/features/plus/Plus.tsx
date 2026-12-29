import {
  PLUS_PERIOD_DAYS,
  PLUS_PRICE_CENTS,
  PLUS_PRODUCTS,
  PLUS_TRIAL_DAYS,
  PlusTierSchema,
  plusChangeCents,
  type PaidPlusTier,
  type PlusTier,
} from '@lumen/contracts';
import { Badge, Button, ListItem, ModeSwitcher, SecurityAlert, Text, space } from '@lumen/ui';
import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { hasPlans, compiledPillars } from '@/pillars/registry';
import { PurchaseSheet } from '@/purchases/PurchaseSheet';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { limitedHome } from '@/state/limits';
import { useSession } from '@/state/session';
import { plusApi } from './api';

const DAY_MS = 86_400_000;

/** Ventajas que ya existen, por pilar compilado. Las demás llegan con su pilar (D-109). */
function usePerks(tier: PlusTier) {
  const { t } = useTranslation();
  if (tier === 'gratis') return [];
  return compiledPillars()
    .filter((p) => p === 'citas')
    .map((p) => ({ pillar: p, text: t(`plus.perk.${p}.${tier}`) }));
}

/** LUMEN Plus (m-nuc-plus, NUC-21): niveles, ventajas por pilar, prueba gratis y cancelación. */
export default function Plus() {
  return hasPlans() ? <Tiers /> : <Redirect href="/inicio" />;
}

function Tiers() {
  const { t } = useTranslation();
  const euros = useEuros();
  const date = useFormatDate({ day: 'numeric', month: 'short', year: 'numeric' });
  const { data, failed, reload } = useFocusedResource(plusApi.status);
  const [chosen, setChosen] = useState<PlusTier | null>(null);
  const [buying, setBuying] = useState(false);
  const tier = chosen ?? (data?.tier === 'gratis' ? 'plus' : (data?.tier ?? 'plus'));
  const paid: PaidPlusTier | null = tier === 'gratis' ? null : tier;
  const perks = usePerks(tier);
  const [cancelling, setCancelling] = useState(false);
  const cancel = async () => {
    await plusApi.cancel();
    await reload();
    setCancelling(false);
  };
  const current = data?.tier === tier;
  const trial = !!data?.trialAvailable;
  // Con un plan en marcha (o cancelado sin acabar) se cambia de nivel sin tocar el periodo: hoy se
  // cobra la diferencia de lo que queda y el precio entero empieza en la renovación.
  const periodEnd = data?.renewsAt ?? data?.endsAt;
  const renewal =
    periodEnd ??
    new Date(Date.now() + (trial ? PLUS_TRIAL_DAYS : PLUS_PERIOD_DAYS) * DAY_MS).toISOString();

  // Todo lo que da es de Citas: a un menor no se le vende, y sin verificar se avisa antes.
  const verification = useSession((s) => s.account?.verification);
  // Congelada o cerrada solo se puede cancelar.
  const limited = useSession((s) => limitedHome(s.account) !== null);
  const footer = (() => {
    if (!data || tier === 'gratis') return undefined;
    if (current && !data.endsAt)
      return (
        <Button
          label={t('plus.cancel')}
          variant="secondary"
          block
          onPress={() => setCancelling(true)}
        />
      );
    if (limited || verification === 'underage') return undefined;
    return (
      <Button
        label={trial ? t('plus.tryFree', { plan: t(`plus.tier.${tier}`) }) : t('plus.subscribe')}
        block
        onPress={() => setBuying(true)}
      />
    );
  })();

  return (
    <Screen
      failed={failed && !data}
      loading={!data && !failed}
      onRefresh={reload}
      header={<ScreenHeader title={t('plus.title')} leading={<BackButton />} />}
      footer={footer}
    >
      <ModeSwitcher
        active={tier}
        onChange={(key) => setChosen(key as PlusTier)}
        modes={PlusTierSchema.options.map((key) => ({ key, label: t(`plus.tier.${key}`) }))}
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] }}>
        <Text variant="titleMd">
          {tier === 'gratis'
            ? t('plus.free')
            : t('plus.perMonth', { price: euros(PLUS_PRICE_CENTS[tier]) })}
        </Text>
        {tier !== 'gratis' && trial ? <Badge label={t('plus.trialBadge')} tone="success" /> : null}
        {current ? <Badge label={t('plus.current')} tone="neutral" /> : null}
      </View>
      {tier !== 'gratis' && verification !== 'approved' ? (
        <SecurityAlert
          tone="warning"
          title={t('plus.needsVerification')}
          text={t(
            verification === 'underage' ? 'plus.adultsOnlyText' : 'plus.needsVerificationText',
          )}
          actions={
            verification === 'underage' || limited ? undefined : (
              <Button
                label={t('kyc.title')}
                variant="secondary"
                small
                onPress={() => router.push('/verificacion')}
              />
            )
          }
        />
      ) : null}
      {current && data?.endsAt ? (
        <SecurityAlert
          tone="info"
          title={t('plus.cancelledTitle')}
          text={t('plus.cancelled', { date: date(data.endsAt) })}
        />
      ) : null}
      {current && data?.renewsAt ? (
        <Text tone="inkMuted">
          {t(data.trial ? 'plus.trialUntil' : 'plus.renewsOn', { date: date(data.renewsAt) })}
        </Text>
      ) : null}
      {tier === 'gratis' ? (
        <Text tone="inkMuted">{t('plus.freeText')}</Text>
      ) : (
        <ListSection title={t('plus.includes')}>
          {perks.map((p, i) => (
            <ListItem
              key={p.pillar}
              icon={p.pillar}
              title={t(`nav.${p.pillar}`)}
              subtitle={p.text}
              fullText
              last={i === perks.length - 1}
            />
          ))}
        </ListSection>
      )}
      {tier !== 'gratis' ? (
        <Text variant="bodySm" tone="inkMuted">
          {perks.length && !current ? `${t('plus.datingPlan')} ` : ''}
          {t('plus.more')}
        </Text>
      ) : null}
      {tier === 'gratis' || (current && data?.endsAt) ? null : (
        <Text variant="bodySm" tone="inkMuted">
          {t('plus.renewNote')}
        </Text>
      )}
      {cancelling ? (
        <ConfirmSheet
          title={t('plus.cancel')}
          text={t('plus.cancelText')}
          cancelLabel={t('plus.keep')}
          onConfirm={cancel}
          onClose={() => setCancelling(false)}
        />
      ) : null}
      {buying && paid ? (
        <PurchaseSheet
          title={t('purchase.title')}
          plan={t(`plus.tier.${paid}`)}
          productId={PLUS_PRODUCTS[paid]}
          todayCents={data ? plusChangeCents(data, paid, new Date()) : 0}
          monthlyCents={PLUS_PRICE_CENTS[paid]}
          renewal={date(renewal)}
          onBought={async (purchase) => {
            await plusApi.subscribe({ tier: paid, purchase });
            setChosen(null);
            await reload();
          }}
          onClose={() => setBuying(false)}
        />
      ) : null}
    </Screen>
  );
}
