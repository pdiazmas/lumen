import {
  DATING_PRODUCTS,
  DatingPlanSchema,
  PLAN_PERKS,
  type DatingPlan,
  type DatingStatus,
} from '@lumen/contracts';
import { Badge, Button, Card, SecurityAlert, Text, space } from '@lumen/ui';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { PurchaseSheet } from '@/purchases/PurchaseSheet';
import { useEuros } from '@/purchases/useEuros';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { safetyApi } from '@/api/safety';
import { citasApi } from './api';
import { hasPlans } from '@/pillars/registry';

/** Ventajas de cada plan, en el orden en que se enseñan. */
function usePerks() {
  const { t } = useTranslation();
  return (plan: DatingPlan) => {
    const perks = PLAN_PERKS[plan];
    return [
      t('citas.perkSuperlikes', { count: perks.superlikesPerWeek }),
      perks.seeLikes ? t('citas.perkSeeLikes') : null,
      perks.filters ? t('citas.perkFilters') : null,
      perks.priority ? t('citas.perkPriority') : null,
    ].filter((perk): perk is string => perk !== null);
  };
}

function PlanCard({
  plan,
  current,
  covered,
  onChoose,
}: {
  plan: DatingPlan;
  current: boolean;
  /** Ya lo da LUMEN Plus: comprarlo aparte sería pagar dos veces. */
  covered: boolean;
  onChoose: () => void;
}) {
  const { t } = useTranslation();
  const perks = usePerks();
  const { priceCents } = PLAN_PERKS[plan];
  const price = useEuros()(priceCents);
  const name = t(`citas.planNames.${plan}`);
  return (
    <Card title={name} description={priceCents ? t('citas.perMonth', { price }) : t('citas.free')}>
      <View style={{ gap: space[2] }}>
        {perks(plan).map((perk) => (
          <Text key={perk} variant="bodySm">
            · {perk}
          </Text>
        ))}
        {current ? (
          <Badge label={t('citas.currentPlan')} tone="success" />
        ) : covered ? null : (
          <Button
            label={t('citas.choosePlan', { plan: name })}
            variant={plan === 'gratis' ? 'secondary' : 'solid'}
            small
            onPress={onChoose}
          />
        )}
      </View>
    </Card>
  );
}

/** Un plan solo sirve si se puede ver y ser visto. */
const canUse = (status: DatingStatus | null) =>
  !!status?.profile && status.verified && !status.removed && !status.restricted;

const inAMonth = () => new Date(Date.now() + 30 * 86_400_000).toISOString();

/**
 * Planes de Citas (CIT-30). Un plan de pago se confirma con la hoja de pago y el servidor comprueba
 * la compra, simulada hasta que haya tienda. LUMEN Plus también da plan de Citas (NUC-21).
 */
export default function Plans() {
  const { t } = useTranslation();
  const date = useFormatDate({ day: 'numeric', month: 'short', year: 'numeric' });
  const { data, failed, reload } = useFocusedResource(citasApi.status);
  const [buying, setBuying] = useState<Exclude<DatingPlan, 'gratis'> | null>(null);
  const [leaving, setLeaving] = useState(false);
  const paying = !!data?.ownPlan && data.ownPlan !== 'gratis';
  // Sin perfil, retirado o con una medida del equipo, no se compra nada, pero lo que se paga se puede dejar.
  const usable = canUse(data);
  if (!hasPlans() || (data && !usable && !paying)) return <Redirect href="/citas" />;
  return (
    <Screen
      failed={failed && !data}
      loading={!data && !failed}
      onRefresh={reload}
      header={<ScreenHeader title={t('citas.plans')} leading={<BackButton />} />}
    >
      <View style={{ gap: space[4] }}>
        <SecurityAlert
          tone="info"
          title={t('citas.simulatedTitle')}
          text={t('citas.simulatedText')}
        />
        {data?.planFromPlus ? (
          <SecurityAlert
            tone="success"
            title={t('citas.planFromPlusTitle')}
            text={t('citas.planFromPlus', { plan: t(`citas.planNames.${data.plan}`) })}
          />
        ) : null}
        {data && paying && (data.planFromPlus || !usable) ? (
          <SecurityAlert
            title={t('citas.planStillOn', { plan: t(`citas.planNames.${data.ownPlan}`) })}
            text={t(data.planFromPlus ? 'citas.planTwice' : 'citas.planStillOnText')}
            actions={
              <Button
                label={t('citas.planLeave')}
                variant="solid"
                small
                onPress={() => setLeaving(true)}
              />
            }
          />
        ) : null}
        {data && usable
          ? DatingPlanSchema.options.map((plan) => (
              <PlanCard
                key={plan}
                plan={plan}
                current={data.plan === plan}
                covered={
                  !!data.planFromPlus &&
                  DatingPlanSchema.options.indexOf(plan) <
                    DatingPlanSchema.options.indexOf(data.plan)
                }
                onChoose={() => (plan === 'gratis' ? setLeaving(true) : setBuying(plan))}
              />
            ))
          : null}
      </View>
      {leaving ? (
        <ConfirmSheet
          title={t(data?.planFromPlus || !usable ? 'citas.planLeave' : 'citas.downgradeTitle')}
          text={t(
            data?.planFromPlus
              ? 'citas.planTwice'
              : data?.plan === 'premium'
                ? 'citas.downgradePremiumText'
                : 'citas.downgradeText',
          )}
          onConfirm={async () => {
            await safetyApi.leaveDatingPlan();
            await reload();
            setLeaving(false);
          }}
          onClose={() => setLeaving(false)}
        />
      ) : null}
      {buying ? (
        <PurchaseSheet
          title={t('purchase.title')}
          plan={t(`citas.planNames.${buying}`)}
          productId={DATING_PRODUCTS[buying]}
          todayCents={PLAN_PERKS[buying].priceCents}
          monthlyCents={PLAN_PERKS[buying].priceCents}
          renewal={date(inAMonth())}
          isStillWanted={async () => {
            const now = await citasApi.status();
            const wanted = canUse(now) && now.ownPlan !== buying;
            if (!wanted) await reload();
            return wanted;
          }}
          onBought={async (purchase) => {
            await citasApi.setPlan({ plan: buying, purchase });
            await reload();
          }}
          onClose={() => setBuying(null)}
        />
      ) : null}
    </Screen>
  );
}
