import { useTranslation } from 'react-i18next';
import { ComingSoon } from '@/shell/ComingSoon';

export default function Buscar() {
  const { t } = useTranslation();
  return <ComingSoon title={t('nav.buscar')} icon="buscar" withBack />;
}
