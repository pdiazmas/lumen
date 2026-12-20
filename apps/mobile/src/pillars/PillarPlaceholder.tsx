import { EmptyState } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { PILLAR_ICONS, type AppPillar } from './registry';

/** Portada provisional de un pilar mientras se construye su fase (patrón «Próximamente» del diseño). */
export function PillarPlaceholder({ pillar, testID }: { pillar: AppPillar; testID?: string }) {
  const { t } = useTranslation();
  const name = t(`nav.${pillar}`);
  return (
    <Screen testID={testID} header={<ScreenHeader title={name} />}>
      <EmptyState
        icon={PILLAR_ICONS[pillar]}
        title={t('pillar.soonTitle', { pillar: name })}
        text={t('pillar.soonText')}
      />
    </Screen>
  );
}
