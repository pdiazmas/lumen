import { useTranslation } from 'react-i18next';
import { AccountsScreen } from './AccountsScreen';
import { controlsApi } from './api';

/** Cuentas restringidas: sus comentarios solo los ven ellas (SOC-24). */
export default function Restricted() {
  const { t } = useTranslation();
  return (
    <AccountsScreen
      title={t('social.restricted')}
      help={t('social.restrictedHelp')}
      empty={t('social.noRestricted')}
      icon="candado"
      load={controlsApi.restricted}
      lift={(id) => controlsApi.restrict(id, false)}
    />
  );
}
