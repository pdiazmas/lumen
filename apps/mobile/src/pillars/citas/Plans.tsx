import { DatingPlanSchema, PLAN_PERKS, type DatingPlan } from '@lumen/contracts';
import { Badge, Button, Card, SecurityAlert, Text, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { citasApi } from './api';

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
  onChoose,
  busy,
}: {
  plan: DatingPlan;
  current: boolean;
  onChoose: () => void;
  busy: boolean;
}) {
  const { t, i18n } = useTranslation();
  const perks = usePerks();
  const { priceCents } = PLAN_PERKS[plan];
  const price = new Intl.NumberFormat(i18n.language, { style: 'currency', currency: 'EUR' }).format(
    priceCents / 100,
  );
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
        ) : (
          <Button
            label={t('citas.choosePlan', { plan: name })}
            variant={plan === 'gratis' ? 'secondary' : 'solid'}
            small
            loading={busy}
            onPress={onChoose}
          />
        )}
      </View>
    </Card>
  );
}

/** Planes de Citas (CIT-30). La compra es simulada hasta que haya tienda: no se cobra nada. */
export default function Plans() {
  const { t } = useTranslation();
  const { data, reload } = useFocusedResource(citasApi.status);
  const choose = useAction(async (plan: DatingPlan) => {
    await citasApi.setPlan(plan);
    await reload();
  });
  return (
    <Screen header={<ScreenHeader title={t('citas.plans')} leading={<BackButton />} />}>
      <View style={{ gap: space[4] }}>
        <SecurityAlert
          tone="info"
          title={t('citas.simulatedTitle')}
          text={t('citas.simulatedText')}
        />
        {choose.error ? <Text tone="danger">{choose.error}</Text> : null}
        {data
          ? DatingPlanSchema.options.map((plan) => (
              <PlanCard
                key={plan}
                plan={plan}
                current={data.plan === plan}
                busy={choose.busy}
                onChoose={() => void choose.run(plan)}
              />
            ))
          : null}
      </View>
    </Screen>
  );
}
