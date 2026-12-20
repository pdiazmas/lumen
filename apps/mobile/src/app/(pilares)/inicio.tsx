import { EmptyState, IconButton, Text, radius, size, space, useTheme, Icon } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useIsDesktop } from '@/shell/useLayout';

function SearchField({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="search"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[2],
        minHeight: size.touch,
        width: 320,
        paddingHorizontal: space[4],
        borderRadius: radius.full,
        backgroundColor: colors.surface1,
      }}
    >
      <Icon name="buscar" size={16} tone="inkSubtle" />
      <Text tone="inkSubtle">{label}</Text>
    </Pressable>
  );
}

/**
 * Inicio (TRV-01; diseños m-trv-inicio y d-trv-inicio). Vacío hasta que los pilares
 * aporten contenido (el inicio unificado completo es TRV-02, fase 5).
 */
export default function Inicio() {
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const actions = (
    <>
      {desktop ? (
        <SearchField
          label={t('home.searchPlaceholder')}
          onPress={() => router.navigate('/buscar')}
        />
      ) : null}
      <IconButton
        icon="buscar"
        label={t('nav.buscar')}
        filled={desktop}
        onPress={() => router.navigate('/buscar')}
      />
      <IconButton
        icon="chat"
        label={t('nav.mensajes')}
        filled={desktop}
        onPress={() => router.navigate('/mensajes')}
      />
      <IconButton
        icon="notificacion"
        label={t('nav.notificaciones')}
        filled={desktop}
        onPress={() => router.navigate('/notificaciones')}
      />
    </>
  );
  return (
    <Screen
      header={<ScreenHeader big title={t('home.greetingAnon')} actions={actions} />}
      aside={
        <>
          <Text variant="titleSm">{t('home.today')}</Text>
          <Text variant="bodySm" tone="inkMuted">
            {t('home.todayEmpty')}
          </Text>
        </>
      }
    >
      <View>
        <Text variant="bodySm" tone="inkMuted" style={{ fontFamily: 'Geist_600SemiBold' }}>
          {t('home.forYou')}
        </Text>
        <EmptyState icon="inicio" title={t('home.emptyTitle')} text={t('home.emptyText')} />
      </View>
    </Screen>
  );
}
