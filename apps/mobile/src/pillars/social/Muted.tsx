import { useTranslation } from 'react-i18next';
import { AccountsScreen } from './AccountsScreen';
import { controlsApi } from './api';

/** Cuentas silenciadas: se siguen, pero lo suyo no sale en el feed ni en las historias. */
export default function Muted() {
  const { t } = useTranslation();
  return (
    <AccountsScreen
      title={t('social.muted')}
      help={t('social.mutedHelp')}
      empty={t('social.noMuted')}
      icon="silencio"
      load={controlsApi.muted}
      lift={(id) => controlsApi.mute(id, false)}
    />
  );
}
