import { Checkbox, Text } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, View } from 'react-native';
import { isRemembered, setRemembered } from '@/state/webStorage';

function Choice() {
  const { t } = useTranslation();
  const [on, setOn] = useState(isRemembered);
  return (
    <View>
      <Checkbox
        label={t('auth.rememberBrowser')}
        value={on}
        onChange={(value) => {
          setRemembered(value);
          setOn(value);
        }}
      />
      <Text variant="bodySm" tone="inkMuted">
        {t('auth.rememberBrowserHelp')}
      </Text>
    </View>
  );
}

/** Solo en la web: si la sesión sigue abierta al cerrar el navegador. En el móvil siempre sigue. */
export const RememberBrowser = () => (Platform.OS === 'web' ? <Choice /> : null);
