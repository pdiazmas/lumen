import type { DatingPlan } from '@lumen/contracts';
import { ListItem } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { hasPlans } from '@/pillars/registry';

/** Quien no puede usar Citas pero sigue pagando un plan tiene que poder dejarlo (CIT-30). */
export function PaidPlan({ plan = 'gratis' }: { plan?: DatingPlan }) {
  const { t } = useTranslation();
  if (plan === 'gratis' || !hasPlans()) return null;
  return (
    <ListItem
      title={t('citas.planStillOn', { plan: t(`citas.planNames.${plan}`) })}
      subtitle={t('citas.planStillOnText')}
      chevron
      last
      onPress={() => router.push('/citas/planes')}
    />
  );
}
