import { useTranslation } from 'react-i18next';
import { ComingSoon } from '@/shell/ComingSoon';

export default function Notificaciones() {
  const { t } = useTranslation();
  return <ComingSoon title={t('nav.notificaciones')} icon="notificacion" withBack />;
}
