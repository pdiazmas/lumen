import { Button, EmptyState, space, useTheme } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

export default function NotFound() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <View
      style={{
        flex: 1,
        justifyContent: 'center',
        backgroundColor: colors.surface0,
        padding: space[5],
      }}
    >
      <EmptyState
        icon="alerta"
        title={t('errors.notFound')}
        action={
          <Button
            label={t('nav.inicio')}
            variant="solid"
            onPress={() => router.replace('/inicio')}
          />
        }
      />
    </View>
  );
}
