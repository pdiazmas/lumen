import { useTranslation } from 'react-i18next';
import { ComingSoon } from '@/shell/ComingSoon';
import { PILLAR_ICONS, type AppPillar } from './registry';

/** Portada provisional de un pilar mientras se construye su fase. */
export function PillarPlaceholder({ pillar, testID }: { pillar: AppPillar; testID?: string }) {
  const { t } = useTranslation();
  return <ComingSoon title={t(`nav.${pillar}`)} icon={PILLAR_ICONS[pillar]} testID={testID} />;
}
