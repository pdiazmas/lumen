import { Icon, Text, space, useAnnouncement, useTheme } from '@lumen/ui';
import { router, usePathname } from 'expo-router';
import { useEffect, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCall } from '@/calls/useCall';
import { usePeerName } from '@/features/messaging/usePeerName';

/** Lo que se queda a la vista cómo ha acabado una llamada que se había dejado detrás. */
const ENDING_MS = 5_000;

function Bar({
  icon,
  text,
  onPress,
}: {
  icon: 'video' | 'telefono';
  text: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  useAnnouncement(text);
  return (
    // La zona de la hora y la batería conserva el color de la pantalla: sobre la franja no se leerían.
    <View style={{ backgroundColor: colors.surface0, paddingTop: insets.top }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={text}
        accessibilityLiveRegion="polite"
        onPress={onPress}
        style={{
          backgroundColor: colors.ink,
          minHeight: 44,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: space[2],
          paddingHorizontal: space[4],
        }}
      >
        <Icon name={icon} color={colors.surface0} size={18} />
        <Text variant="bodySm" tone="surface0">
          {text}
        </Text>
      </Pressable>
    </View>
  );
}

/**
 * Con una llamada en marcha y otra pantalla delante, una franja arriba dice cómo va y lleva de vuelta
 * a ella; si acaba, cuenta por qué. Las pantallas de debajo ya no dejan el hueco de la muesca.
 */
export function CallBar({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { calls, call, ending } = useCall();
  const waitingId = call?.waiting[0];
  const waiting = usePeerName(waitingId ?? '');
  const visible = !usePathname().startsWith('/llamada/') && !!(call ?? ending);
  const endedBehind = visible && !call && !!ending;
  useEffect(() => {
    if (!endedBehind) return undefined;
    const timer = setTimeout(() => calls?.forgetEnding(), ENDING_MS);
    return () => clearTimeout(timer);
  }, [endedBehind, calls]);
  const back = (text: string) => `${text} · ${t('calls.back')}`;
  const bar = !visible ? null : !call ? (
    <Bar
      icon="telefono"
      text={t(`calls.ending.${ending!}`)}
      onPress={() => calls?.forgetEnding()}
    />
  ) : call.phase === 'ringing' ? (
    <Bar
      icon={call.video ? 'video' : 'telefono'}
      text={`${t('calls.incomingCall')} · ${t('calls.reply')}`}
      onPress={() => router.push('/llamada/entrante')}
    />
  ) : (
    <Bar
      icon={call.video ? 'video' : 'telefono'}
      text={back(waitingId ? t('calls.wantsToJoin', { name: waiting }) : t('calls.inProgress'))}
      onPress={() => router.push('/llamada/actual')}
    />
  );
  return (
    <>
      {bar}
      <SafeAreaInsetsContext.Provider value={bar ? { ...insets, top: 0 } : insets}>
        {children}
      </SafeAreaInsetsContext.Provider>
    </>
  );
}
