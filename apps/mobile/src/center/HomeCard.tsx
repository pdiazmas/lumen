import type { HomeItem } from '@lumen/contracts';
import { Avatar, Icon, Text, radius, space, useTheme } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { homeItemText, TOPIC_ICONS } from './text';

/** Cuánto se monta cada foto sobre la anterior en la fila de personas. */
const OVERLAP = -space[3];

/**
 * Tarjeta de un pilar en el feed de Inicio (m-trv-inicio, TRV-02): de qué pilar es, quién está
 * detrás y a dónde lleva. Grande, para que destaque entre las publicaciones.
 */
export function HomeCard({ item }: { item: HomeItem }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { title, subtitle, href } = homeItemText(item, t);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${subtitle}`}
      onPress={() => router.push(href)}
      style={({ pressed }) => ({
        gap: space[4],
        padding: space[5],
        borderRadius: radius.xl,
        backgroundColor: pressed ? colors.surface2 : colors.surface1,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
        <Icon name={TOPIC_ICONS[item.topic]} size={16} tone="inkMuted" />
        <Text variant="caption" tone="inkMuted" style={{ flex: 1, textTransform: 'uppercase' }}>
          {t(`center.topic.${item.topic}`)}
        </Text>
        <Icon name="siguiente" size={16} tone="inkSubtle" />
      </View>
      {item.actors.length ? (
        <View style={{ flexDirection: 'row' }}>
          {item.actors.map((person, i) => (
            <View
              key={person.accountId}
              style={{
                marginLeft: i ? OVERLAP : 0,
                borderRadius: radius.full,
                borderWidth: 2,
                borderColor: colors.surface1,
              }}
            >
              <Avatar
                name={person.displayName ?? person.username}
                verified={person.verified}
                large
              />
            </View>
          ))}
        </View>
      ) : null}
      <View style={{ gap: space[1] }}>
        <Text variant="titleMd">{title}</Text>
        <Text tone="inkMuted">{subtitle}</Text>
      </View>
    </Pressable>
  );
}
