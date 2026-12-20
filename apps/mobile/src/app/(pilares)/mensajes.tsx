import { useTranslation } from 'react-i18next';
import { ComingSoon } from '@/shell/ComingSoon';

export default function Mensajes() {
  const { t } = useTranslation();
  return <ComingSoon title={t('nav.mensajes')} icon="chat" withBack />;
}
